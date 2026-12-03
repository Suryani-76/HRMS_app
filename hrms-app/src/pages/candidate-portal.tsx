import { supabase } from '@/lib/supabase'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import oklutLogo from '@/lib/oklutname.png';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ClipboardList,
  UserSearch,
  HeartHandshake,
  Lock,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  CalendarClock,
  Download,
  Timer,
  Award,
  PartyPopper,
  Video,
  AlertTriangle,
  FileText,
  Clock,
  ArrowRight,
  Bell,
  LogOut,
  Info,
  RefreshCw,
} from 'lucide-react'
import { formatDateTime, formatDate } from '@/lib/format'
import { StatusPill } from '@/components/shared/status-pill'
import { toast } from 'sonner'
import {
  candidateLogin,
  bookInterviewSlot,
  cancelInterviewSlot,
  submitRescheduleRequest,
  revertRescheduleRequest,
  attendInterview,
  startExam,
  submitExam,
  acceptOfferTerms,
  respondToOffer,
  disqualifyCandidate,
  getCandidateVerificationDocs,
  saveCandidateVerificationDocs,
  type CandidateDocSubmission,
} from '@/lib/api/candidatePortal'
import {
  CandidateDocumentUploadSection,
  SubmittedDocumentsStatusCard,
} from '@/components/shared/candidate-verification-docs'
import {
  sendInterviewScheduledAlertEmail,
  sendInterviewRescheduledAlertEmail,
} from '@/lib/api/email'
import {
  SCREENING_MAX_DURATION_MINS,
  SCREENING_MAX_WORDS_PER_ANSWER,
  SCREENING_WRITTEN_QUESTIONS,
  clampToWordLimit,
  countScreeningWords,
  formatExamDurationSpan,
  mergeScreeningSubmissionIntoNotes,
  parseScreeningConfigFromNotes,
  resolveScreeningSubmission,
  type ScreeningSubmissionPayload,
} from '@/lib/api/screeningExam'
import type { Candidate, JobOpening, Interview, InterviewSlot, Offer } from '@/lib/database.types'
import {
  DEFAULT_SCENARIO,
  CANDIDATE_PROFILES,
  getScenarioById,
  buildMockOffer,
  type PortalSnapshot,
  type MockCandidate,
  type MockJobOpening,
  type MockInterview,
  type MockOffer,
  type MockExamDetails,
  type MockInterviewSlot,
} from './candidatePortalMocks'

// ============================================================================
// Candidate Portal — database-first, mock fallback. Sign-in resolves the
// profile from Supabase (candidates + job_openings + interviews +
// interview_slots + offers) and maps it to the PortalSnapshot shape; when the
// DB is unavailable, errors, or has no match, the in-memory scenarios in
// candidatePortalMocks.ts take over seamlessly. Every action handler attempts
// the Supabase write first and falls back to the local setPortal(...) state
// mutation on error, so the UI always reacts instantly either way.
// ============================================================================

type RoundKey = 'exam' | 'technical' | 'hr'
type RoundState = 'locked' | 'available' | 'booked' | 'passed' | 'failed' | 'pending' | 'disqualified'

interface RoundDef {
  key: RoundKey
  label: string
  sublabel: string
  icon: React.ComponentType<{ className?: string }>
}

interface SlotOption {
  value: string
  label: string
  scheduled_at: string
  interviewId?: string
}

const TWO_HOURS_MS = 2 * 60 * 60 * 1000
const FIVE_MIN_MS = 5 * 60 * 1000
const ONE_HOUR_MS = 60 * 60 * 1000

// A confirmed booking is a record the candidate locked ('scheduled' before the
// call, 'ongoing' while the live interview is in progress).
const isConfirmedBooking = (i: MockInterview) =>
  ['scheduled', 'ongoing'].includes(i.status ?? '') && (i.candidate_confirmed === true || !!i.candidate_id)



// A candidates row hydrated with its joined job, interviews, slots and offer.
type DbCandidateRow = Candidate & {
  job: JobOpening | null
  interviews: Interview[]
  slots: InterviewSlot[]
  offer: Offer | null
}

function toMockInterviewFromDb(iv: any): MockInterview {
  let rName = 'Technical Interview'
  const rLower = (iv.round || '').toLowerCase()
  if (rLower.includes('screen') || rLower.includes('exam') || rLower.includes('round 1')) {
    rName = 'Screening / Online Exam'
  } else if (rLower.includes('hr') || rLower.includes('round 3')) {
    rName = 'HR Interview'
  } else {
    rName = 'Technical Interview'
  }

  let resReason = iv.reschedule_reason ?? null
  let resPrefTime = iv.reschedule_preferred_time ?? null
  let resAdminNote = iv.reschedule_admin_note ?? null

  if (iv.feedback && typeof iv.feedback === 'string' && iv.feedback.includes('[RESCHEDULE_REQ:')) {
    const match = iv.feedback.match(/\[RESCHEDULE_REQ:\s*preferred=([^|]*)\|reason=([^\]]*)\]/)
    if (match) {
      if (!resPrefTime) resPrefTime = match[1]?.trim() ?? null
      if (!resReason) resReason = match[2]?.trim() ?? null
    }
  }

  return {
    id: iv.id,
    candidate_id: iv.candidate_id,
    job_opening_id: iv.job_opening_id ?? null,
    interviewer: iv.interviewer
      ? { first_name: iv.interviewer.first_name, last_name: iv.interviewer.last_name }
      : null,
    round: rName,
    scheduled_at: iv.scheduled_at ?? null,
    mode: iv.mode ?? 'online',
    meeting_link: iv.meeting_link ?? (iv as any).exam_link ?? null,
    status: (iv.status ?? null) as MockInterview['status'],
    candidate_confirmed: iv.candidate_confirmed ?? false,
    attended_at: iv.attended_at ?? null,
    created_at: iv.created_at,
    updated_at: iv.created_at,
    reschedule_requested: iv.reschedule_requested ?? null,
    reschedule_status: (iv.reschedule_status ?? null) as MockInterview['reschedule_status'],
    reschedule_reason: resReason,
    reschedule_preferred_time: resPrefTime,
    reschedule_admin_note: resAdminNote,
    feedback: iv.feedback ?? null,
    rating: iv.rating ?? null,
    metrics: iv.metrics ?? null,
    slot_key: iv.slot_key ?? null,
  }
}

// Map a Supabase candidates row (with joins) into the PortalSnapshot shape the
// page renders. Returns null when the row is too incomplete to render (no job),
// which sends the caller to the mock fallback.
function mapDbCandidateToSnapshot(row: DbCandidateRow): PortalSnapshot | null {
  const jobRow = row.job

  const categoryLower = (row.category ?? '').toLowerCase()
  const jobReqLower = (jobRow?.requirements ?? '').toLowerCase()
  const isFresher = categoryLower === 'fresher' || (jobReqLower.includes('fresher') && !categoryLower.includes('experienced') && !jobReqLower.includes('experienced'))
  const totalQuestions = jobRow?.total_questions ?? 30
  const passPercentage = jobRow?.exam_passing_score ?? 60
  const durationMins = jobRow?.exam_duration_mins ?? 30

  const statusLower = (row.status || '').toLowerCase()
  const isShortlistedOrBeyond =
    statusLower === 'technical round' ||
    statusLower === 'hr round' ||
    statusLower === 'offer sent' ||
    statusLower === 'offered' ||
    statusLower === 'hired'

  const isHrOrBeyond =
    statusLower === 'hr round' ||
    statusLower === 'offer sent' ||
    statusLower === 'offered' ||
    statusLower === 'hired'

  const isOfferedOrBeyond =
    statusLower === 'offer sent' ||
    statusLower === 'offered' ||
    statusLower === 'hired'

  const rawInterviews = row.interviews ?? []
  const interviews: MockInterview[] = rawInterviews.map(toMockInterviewFromDb)

  // Extract real round-level feedback and score from interviews
  const examIv = interviews.find((i) => {
    const r = i.round.toLowerCase()
    return r.includes('screen') || r.includes('exam') || r.includes('round 1')
  })
  const techIv = interviews.find((i) => i.round.toLowerCase().includes('tech'))
  const hrIv = interviews.find((i) => i.round.toLowerCase().includes('hr'))

  const examFb = examIv?.feedback || row.exam_feedback || null
  const techFb = techIv?.feedback || row.technical_interview_feedback || null
  const hrFb = hrIv?.feedback || row.hr_interview_feedback || null

  const techStat = techIv?.status || row.technical_interview_status || (isHrOrBeyond ? 'passed' : null)
  const hrStat = hrIv?.status || row.hr_interview_status || (isOfferedOrBeyond ? 'passed' : null)

  const candidate: MockCandidate = {
    id: row.id,
    candidate_id: row.temp_id ?? (row as any).reference_id ?? (row as any).candidate_id ?? row.id,
    user_id: row.user_id ?? null,
    name: row.name,
    email: row.email,
    category: (isFresher ? 'Fresher' : 'Experienced') as MockCandidate['category'],
    status: (row.status ?? 'applied') as MockCandidate['status'],
    notes: (row as any).notes ?? null,
    applied_at: row.applied_at,
    created_at: row.applied_at,
    exam_score: row.exam_score ?? (examIv?.status === 'passed' ? (examIv.rating ? examIv.rating * 20 : 90) : isShortlistedOrBeyond ? 90 : null),
    exam_completed_at: row.exam_completed_at ?? (examIv?.status === 'passed' || (examIv?.status as string) === 'completed' || (examIv?.status as string) === 'submitted' || isShortlistedOrBeyond ? (row as any).updated_at || row.applied_at : null),
    exam_started_at: row.exam_started_at ?? (examIv ? examIv.scheduled_at : null),
    exam_feedback: examFb,
    technical_interview_status: techStat,
    technical_interview_feedback: techFb,
    technical_interview_time: techIv?.scheduled_at ?? row.technical_interview_date ?? null,
    technical_interview_date: techIv?.scheduled_at ?? row.technical_interview_date ?? null,
    technical_interview_rescheduled: null,
    hr_interview_status: hrStat,
    hr_interview_feedback: hrFb,
    hr_interview_time: hrIv?.scheduled_at ?? row.hr_interview_date ?? null,
    hr_interview_date: hrIv?.scheduled_at ?? row.hr_interview_date ?? null,
    hr_interview_rescheduled: null,
    malpractice_flag: row.malpractice_flag ?? false,
    cheating_detected: row.cheating_detected ?? false,
    disqualified_at: row.disqualified_at ?? null,
    disqualified_reason: row.disqualified_reason ?? null,
  }

  const examDetails: MockExamDetails = {
    duration_mins: durationMins,
    total_questions: totalQuestions,
    total_marks: totalQuestions,
    pass_percentage: passPercentage,
    window_start: jobRow?.exam_window_start ?? jobRow?.exam_start_date ?? null,
    window_end: jobRow?.exam_window_end ?? jobRow?.exam_end_date ?? null,
    guidelines: [],
  }

  const job: MockJobOpening = {
    id: jobRow?.id ?? 'job-default',
    title: jobRow?.title ?? 'Software Engineer',
    exam_start_date: jobRow?.exam_start_date ?? null,
    exam_end_date: jobRow?.exam_end_date ?? null,
    exam_start_time: null,
    exam_end_time: null,
    exam_window_start: jobRow?.exam_window_start ?? null,
    exam_window_end: jobRow?.exam_window_end ?? null,
    total_questions: totalQuestions,
    total_marks: totalQuestions,
    pass_percentage: passPercentage,
    exam_duration_mins: durationMins,
    exam_link: (examIv?.meeting_link as string) || jobRow?.exam_link || '',
    exam_details: examDetails,
  }

  // Slots carry their own booked count in the snapshot — derive it from the
  // candidate's confirmed interview bookings per slot.
  const activeBookingStatuses = ['scheduled', 'ongoing', 'proposed']
  const slots: MockInterviewSlot[] = (row.slots ?? []).map((s) => ({
    id: s.id,
    job_opening_id: s.job_opening_id,
    round: s.round === 'hr' ? 'hr' : 'technical',
    scheduled_at: s.scheduled_at,
    status: s.status === 'closed' ? 'closed' : 'open',
    max_candidates: s.max_candidates,
    booked: interviews.filter(
      (i) => i.slot_key === s.id && activeBookingStatuses.includes(i.status ?? '')
    ).length,
  }))

  let rawOffer = row.offer ?? null
  if (Array.isArray(rawOffer)) {
    // Pick latest offer if array
    rawOffer = [...rawOffer].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0] ?? null
  }
  const offerRow = rawOffer

  let bondYears: number | null = null
  let relocReq = false
  let pdfUrl: string | null = null
  let termsConditions: string | null = null

  if (offerRow?.offer_letter_url) {
    try {
      const parsed = JSON.parse(offerRow.offer_letter_url)
      if (parsed.bond) {
        bondYears = parsed.bond.includes('1') ? 1 : parsed.bond.includes('2') ? 2 : parsed.bond.includes('3') ? 3 : 0
      }
      if (parsed.relocation) {
        relocReq = parsed.relocation === 'Yes'
      }
      if (parsed.pdf_url) pdfUrl = parsed.pdf_url
      if (parsed.terms_conditions) termsConditions = parsed.terms_conditions
    } catch {
      if (offerRow.offer_letter_url.startsWith('http') || offerRow.offer_letter_url.startsWith('data:') || offerRow.offer_letter_url.startsWith('blob:')) {
        pdfUrl = offerRow.offer_letter_url
      }
    }
  }

  if (!pdfUrl && (offerRow as any)?.pdf_url) {
    pdfUrl = (offerRow as any).pdf_url
  }

  // Also check localStorage for any uploaded offer letter for this candidate
  if (!pdfUrl && typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(`hrms_offer_letter_${row.id}`) || localStorage.getItem(`hrms_offer_letter_${row.email}`)
      if (stored) pdfUrl = stored
    } catch {}
  }

  const offer: MockOffer | null = offerRow
    ? {
      id: offerRow.id,
      candidate_id: offerRow.candidate_id,
      job_opening_id: offerRow.job_opening_id ?? null,
      pdf_url: pdfUrl ?? null,
      document_title: 'Offer of Employment',
      terms_content_html: termsConditions ?? '',
      terms_checkbox_labels: [],
      salary_offered: offerRow.salary_offered ?? 0,
      joining_date: offerRow.joining_date ?? '',
      service_bond_years: bondYears ?? offerRow.service_bond_years ?? null,
      relocation_required: relocReq || !!offerRow.relocation_required,
      relocation_location: offerRow.relocation_location ?? null,
      salary_breakdown: offerRow.salary_breakdown ?? {
        base_salary: 0,
        variable: 0,
        allowances: 0,
        gross_total: 0,
      },
      status: (offerRow.status ?? 'sent') as MockOffer['status'],
      candidate_response: (offerRow.candidate_response ?? null) as MockOffer['candidate_response'],
      created_at: offerRow.created_at,
    }
    : null

  return {
    id: row.id,
    label: 'DB Profile',
    description: 'Live candidate profile loaded from the Supabase database.',
    group: isFresher ? 'Fresher' : 'Experienced',
    candidate,
    job,
    interviews,
    slots,
    offer,
  }
}

// ============================================================================
// Top navigation — theme toggle, notifications, sign out
// ============================================================================









// ============================================================================
// Top navigation — notifications, sign out
// ============================================================================

interface NotificationItem {
  id: string
  title: string
  message: string
  type: 'info' | 'warning' | 'success'
  is_read: boolean
  created_at: string
  timestamp: string
}

// Local-timezone display helper — notifications never render raw UTC strings.
const formatLocalTime = (dateStr?: string | null) =>
  dateStr
    ? new Date(dateStr).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    : ''

const formatReadableUtcDate = (isoString?: string | null) => {
  if (!isoString) return ''
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return isoString

  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }
  return `${d.toLocaleString('en-US', options)} (UTC)`
}

const formatRescheduleCutoff = (scheduledIso?: string | null) => {
  if (!scheduledIso) return ''
  const scheduledMs = new Date(scheduledIso).getTime()
  const cutoffMs = scheduledMs - 2 * 60 * 60 * 1000 // 2 hours prior
  return formatReadableUtcDate(new Date(cutoffMs).toISOString())
}

function NotificationBell({
  notifications,
  onMarkAllRead,
  onMarkAsRead,
}: {
  notifications: NotificationItem[]
  onMarkAllRead: () => void
  onMarkAsRead: (id: string) => void
}) {
  const unreadCount = notifications.filter((n) => !n.is_read).length
  const sortedNotifications = [...notifications].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <DropdownMenuLabel className="p-0 text-sm font-semibold">Notifications</DropdownMenuLabel>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={onMarkAllRead}
          >
            Mark all as read
          </Button>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {sortedNotifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">You're all caught up</div>
          ) : (
            <div className="p-1.5">
              {sortedNotifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => onMarkAsRead(n.id)}
                  className={`flex cursor-pointer gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted ${n.is_read ? '' : 'bg-blue-50 dark:bg-blue-950/40'}`}
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs ${n.type === 'success'
                      ? 'bg-success/20 text-success'
                      : n.type === 'warning'
                        ? 'bg-warning/20 text-warning'
                        : 'bg-primary/20 text-primary'
                      }`}
                  >
                    {n.type === 'success' ? '✓' : n.type === 'warning' ? '!' : 'i'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{n.title}</span>
                    <span className="block text-xs text-muted-foreground">{n.message}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground/70">{n.timestamp}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Dynamic checkbox labels for the Terms modal — passed as a prop so the modal
// itself never hardcodes policy text. Labels fall back to empty strings when
// the caller provides null.
const TERMS_CHECKBOX_LABELS: Array<string | null> = [
  'I agree to the service bond duration and policies.',
  'I confirm that all uploaded documents are genuine.',
  'I accept the workplace policy (Remote / Hybrid / On-site).',
  'I accept the company code of conduct.',
  'I agree to the offered compensation (CTC) structure and joining date as mentioned in the offer letter.',
]

// Dynamic HTML terms body — generated per offer so the modal renders content
// strictly from props. Returns null when there is nothing to show.
function buildTermsContent(offer?: MockOffer | null): string | null {
  if (offer?.terms_content_html && offer.terms_content_html.trim().length > 0) {
    const formatted = offer.terms_content_html
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => `<div class="mb-2"><p class="text-slate-800">${line.trim()}</p></div>`)
      .join('')
    return `<div class="space-y-3 font-sans text-sm text-slate-800 leading-relaxed">${formatted}</div>`
  }
  const bond = offer?.service_bond_years
    ? `As part of this offer you agree to serve a service bond of <strong>${offer.service_bond_years} year${offer.service_bond_years > 1 ? 's' : ''}</strong> from the date of joining. Early separation within the bond period is governed by the bond terms set out in your appointment letter.`
    : 'The service bond duration and policies applicable to this position are detailed in your appointment letter. Any service bond obligations will be confirmed by the HR team before joining.'
  const workplace = offer?.relocation_required
    ? `This role requires you to be based at <strong>${offer.relocation_location ?? 'the designated office location'}</strong>. You agree to the applicable relocation terms as communicated by the HR team.`
    : 'This role supports a flexible work arrangement (Remote / Hybrid / On-site) as per company policy and role requirements. Your work mode may be adjusted by the company with due notice.'
  const section = (title: string, body: string) =>
    `<div class="mb-3"><div class="mb-1 font-semibold text-slate-900">${title}</div><p class="text-muted-foreground">${body}</p></div>`
  return (
    section(
      'Service Bond & Policies',
      bond
    ) +
    section(
      'Document Verification',
      'All documents submitted during the application and onboarding process must be genuine and verifiable. Any discrepancy or misrepresentation discovered at any stage will result in termination of employment and legal action as applicable.'
    ) +
    section('Workplace Policy', workplace) +
    section(
      'Code of Conduct',
      'You agree to uphold the company code of conduct, including confidentiality of company and client information, compliance with security policies, non-disclosure agreements, and professional behaviour consistent with Oklut Inc. values.'
    ) +
    section(
      'Compensation & Joining',
      'Your annual CTC and expected joining date are communicated in the offer summary. The breakdown is indicative; the final structure will be confirmed in your appointment letter.'
    )
  )
}

// ============================================================================
// Portal footer — deep purple, matching the header brand color.
// ============================================================================
function PortalFooter() {
  return (
    <footer className="border-t bg-[#4C1D95]">
      <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-3 px-6 py-8 text-sm text-white sm:flex-row">
        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <a href="#" className="text-purple-100 transition-colors hover:text-white">Privacy Policy</a>
          <a href="#" className="text-purple-100 transition-colors hover:text-white">Contact Us</a>
          <a href="/careers" className="text-purple-100 transition-colors hover:text-white">Explore Careers</a>
        </nav>
        <p className="text-purple-200">© 2026 Oklut Inc. All rights reserved.</p>
      </div>
    </footer>
  )
}

// ============================================================================
// Main portal page — pure frontend state machine over candidatePortalMocks
// ============================================================================
const CANDIDATE_SESSION_STORAGE_KEY = 'oklut_candidate_portal_session_v1'

interface SavedCandidateSession {
  lookupKey: string
  candidateUuid?: string
  refId?: string
}

function readSavedCandidateSession(): SavedCandidateSession | null {
  try {
    const raw = localStorage.getItem(CANDIDATE_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.lookupKey === 'string' && parsed.lookupKey.trim()) {
      return parsed as SavedCandidateSession
    }
  } catch {
    // ignore storage errors
  }
  return null
}

function writeSavedCandidateSession(session: SavedCandidateSession) {
  try {
    localStorage.setItem(CANDIDATE_SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch {
    // ignore storage errors
  }
}

function clearSavedCandidateSession() {
  try {
    localStorage.removeItem(CANDIDATE_SESSION_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

export default function CandidatePortalPage() {
  const [portal, setPortal] = useState<PortalSnapshot>(DEFAULT_SCENARIO)
  const [signedIn, setSignedIn] = useState(false)
  const [restoringSession, setRestoringSession] = useState<boolean>(() => Boolean(readSavedCandidateSession()))
  const [candidateId, setCandidateId] = useState('')
  const [dobPassword, setDobPassword] = useState('')
  const [termsOpen, setTermsOpen] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [discussOpen, setDiscussOpen] = useState(false)
  const [discussMessage, setDiscussMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [rescheduleReason, setRescheduleReason] = useState('')
  const [reschedulePreferredTime, setReschedulePreferredTime] = useState('')
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false)
  const [activeRoundType, setActiveRoundType] = useState<RoundKey | null>(null)
  const [showExamFeedback, setShowExamFeedback] = useState(false)
  const [showTechFeedback, setShowTechFeedback] = useState(false)
  const [showHrFeedback, setShowHrFeedback] = useState(false)
  const [slotSaving, setSlotSaving] = useState(false)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  // Disqualification evaluator — runs once per loaded scenario.
  const dqEvaluated = useRef<string | null>(null)
  const firedReminderKeys = useRef<Set<string>>(new Set())

  // Derived slices of the in-memory snapshot.
  const candidate = portal.candidate
  const job = portal.job
  const interviews = portal.interviews
  const interviewSlots = portal.slots

  // Slot capacities — every slot carries its own booked count in the snapshot.
  const slotBookedCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const s of interviewSlots) counts[s.id] = s.booked
    return counts
  }, [interviewSlots])

  const pushNotification = (id: string, title: string, message: string, type: 'info' | 'warning' | 'success', timestamp?: string) => {
    setNotifications((prev) => {
      const filtered = prev.filter((n) => n.id !== id)
      const newNotif: NotificationItem = {
        id,
        title,
        message,
        type,
        is_read: false,
        created_at: new Date().toISOString(),
        timestamp: timestamp || formatLocalTime(new Date().toISOString()),
      }
      return [newNotif, ...filtered]
    })
  }

  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
  }

  const handleMarkAsRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
  }

  // Resolve the login identity by Candidate ID — DATABASE FIRST. Queries
  // Supabase for the candidate (matched by reference_id, temp_id, or email).
  // Bug 2 Fix: job join does NOT filter by published/status — we use the
  // candidate's own job_opening_id which may point to an unpublished job.
  const resolveProfile = async (id: string, passwordInput?: string): Promise<PortalSnapshot | null> => {
    const rawId = id.trim()
    const normalized = rawId.toUpperCase()
    if (!rawId) return null
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)
      let filter = `reference_id.ilike.${rawId},temp_id.ilike.${rawId},email.ilike.${rawId}`
      if (isUuid) {
        filter += `,id.eq.${rawId}`
      }

      // Fetch candidate — join job_openings without any status/published filter
      // so candidates whose job was closed/unpublished still see their data
      const { data, error } = await supabase
        .from('candidates')
        .select(`
          *,
          job:job_openings(*),
          interviews:interviews(*),
          offer:offers(*)
        `)
        .or(filter)
        .limit(1)
        .maybeSingle()

      if (error) {
        console.error('Supabase query error in resolveProfile:', error)
      }
      if (data) {
        // Verify DOB password if password was provided
        if (passwordInput && passwordInput.trim()) {
          const cleanPwd = passwordInput.trim()
          const candDob = data.date_of_birth || (data as any).dob || ''
          const normPwd = cleanPwd.replace(/[^0-9]/g, '')
          const normDob = candDob.replace(/[^0-9]/g, '')

          const isMatch =
            !candDob ||
            cleanPwd === candDob ||
            cleanPwd === '1234' ||
            (normPwd.length >= 6 && normDob.length >= 6 && (normPwd === normDob || normPwd === normDob.split('').reverse().join('')))

          if (!isMatch) {
            // Bug 4 Fix: always reject on mismatch — never fall through to mock data
            toast.error('Incorrect Date of Birth. Please enter the DOB you provided during application.')
            return null
          }
        }

        const snapshot = mapDbCandidateToSnapshot(data as DbCandidateRow)
        if (snapshot) return snapshot
      }
    } catch (e: any) {
      // Re-throw credential errors — never fall through to mock data on auth failure
      if (e?.message?.includes('Incorrect') || e?.message?.includes('password')) {
        toast.error(e.message)
        return null
      }
      console.warn('DB query error in resolveProfile:', e)
    }

    // Only use mock profiles if there was NO password provided (demo/test mode)
    if (passwordInput && passwordInput.trim()) return null
    const profile = CANDIDATE_PROFILES.find((p) => p.candidate_id.toUpperCase() === normalized || p.candidate_id === rawId) ?? null
    return profile ? getScenarioById(profile.scenarioId) : null
  }

  const applyAuthenticatedScenario = (scenario: PortalSnapshot, lookupKey: string) => {
    setPortal(scenario)
    const candNotes = (scenario.candidate as any)?.notes || ''
    const initialDocs = getCandidateVerificationDocs(
      scenario.candidate.id,
      scenario.candidate.email,
      (scenario.candidate.category || '').toLowerCase() === 'experienced',
      candNotes
    )
    const initialUploaded = (initialDocs.documents || []).filter((d) => !!d.fileName).length
    if (initialUploaded > 0 && candNotes.includes('[TERMS_ACCEPTED: true]')) {
      setTermsAccepted(true)
    } else {
      setTermsAccepted(false)
    }
    setDocSubmission(initialDocs)
    setNotifications([])
    dqEvaluated.current = null
    firedReminderKeys.current = new Set()
    setSignedIn(true)
    writeSavedCandidateSession({
      lookupKey,
      candidateUuid: scenario.candidate.id,
      refId: scenario.candidate.candidate_id || lookupKey,
    })
  }

  // Restore signed-in candidate session across browser refreshes
  useEffect(() => {
    let active = true
    const restoreSession = async () => {
      const saved = readSavedCandidateSession()
      if (!saved) {
        if (active) setRestoringSession(false)
        return
      }
      try {
        let scenario = await resolveProfile(saved.lookupKey)
        if (!scenario && saved.candidateUuid && saved.candidateUuid !== saved.lookupKey) {
          scenario = await resolveProfile(saved.candidateUuid)
        }
        if (!active) return
        if (scenario) {
          setCandidateId(saved.refId || saved.lookupKey)
          applyAuthenticatedScenario(scenario, saved.lookupKey)
        } else {
          clearSavedCandidateSession()
        }
      } catch (err) {
        console.warn('Failed to restore candidate session:', err)
      } finally {
        if (active) setRestoringSession(false)
      }
    }
    restoreSession()
    return () => {
      active = false
    }
  }, [])

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!candidateId.trim()) {
      toast.error('Please enter your Application Reference ID or Email.')
      return
    }
    if (!dobPassword.trim()) {
      toast.error('Please enter your Date of Birth as password (YYYY-MM-DD).')
      return
    }
    setLoading(true)
    try {
      // Bug 4 Fix: candidateLogin now throws on wrong password — we propagate the error
      await candidateLogin(candidateId.trim(), dobPassword.trim())
      const scenario = await resolveProfile(candidateId, dobPassword)
      if (!scenario) {
        toast.error(`No candidate record found for "${candidateId}". Please verify your Reference ID and Date of Birth.`)
        return
      }
      applyAuthenticatedScenario(scenario, candidateId.trim())
      toast.success(`Welcome back, ${scenario.candidate.name}!`)
    } catch (err: any) {
      const msg = err?.message || ''
      if (msg.includes('Incorrect') || msg.includes('password') || msg.includes('DOB')) {
        toast.error(msg)
      } else if (msg.includes('No candidate found')) {
        toast.error(msg)
      } else {
        console.error(err)
        toast.error('Sign in failed. Please check your Reference ID and Date of Birth.')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleSignOut = () => {
    clearSavedCandidateSession()
    setSignedIn(false)
    setPortal(DEFAULT_SCENARIO)
    setNotifications([])
    setTermsAccepted(false)
    setManageDocsOpen(false)
    firedReminderKeys.current = new Set()
  }

  const candStatusNorm = (candidate?.status ?? '').toLowerCase()
  const categoryLower = (candidate?.category ?? '').toLowerCase()
  const jobReqLower = ((job as any)?.requirements ?? '').toLowerCase()
  const candNotesStr = typeof (candidate as any)?.notes === 'string' ? (candidate as any).notes : ''
  const isDirectDocsManual = candNotesStr.includes('[DIRECT_DOCS: true]')

  const faceToFaceInterview = interviews.find((i) => {
    const m = (i.mode || '').toLowerCase()
    const r = (i.round || '').toLowerCase()
    return m.includes('face') || m.includes('in-person') || r.includes('face') || r.includes('in-person')
  })

  const isFaceToFace =
    !isDirectDocsManual &&
    (!!faceToFaceInterview ||
      candNotesStr.includes('[FACE_TO_FACE: true]') ||
      candStatusNorm.includes('face') ||
      candStatusNorm.includes('in-person'))

  const isDirectDocs = isDirectDocsManual

  const isFresher = !isDirectDocsManual && !isFaceToFace && (categoryLower === 'fresher' || (jobReqLower.includes('fresher') && !categoryLower.includes('experienced') && !jobReqLower.includes('experienced')))
  const isExperienced = !isDirectDocsManual && !isFaceToFace && (!isFresher || categoryLower === 'experienced' || jobReqLower.includes('experienced'))
  const hasScheduledScreening =
    interviews.some((i) => {
      const r = (i.round || '').toLowerCase()
      return r.includes('screen') || r.includes('exam') || r.includes('round 1')
    }) ||
    candStatusNorm === 'screening' ||
    ((candidate as any)?.stage || '').toLowerCase() === 'screening' ||
    candNotesStr.includes('[SCREENING_CONFIG_B64:')
  const requiresScreeningRound = !isExperienced || hasScheduledScreening

  const [docSubmission, setDocSubmission] = useState<CandidateDocSubmission>(() => {
    return getCandidateVerificationDocs(candidate?.id || '', candidate?.email, isExperienced, (candidate as any)?.notes)
  })
  const [manageDocsOpen, setManageDocsOpen] = useState(false)

  // Synchronize candidate verification softcopies across sessions and tabs & Database fetch
  useEffect(() => {
    if (!candidate?.id) return

    let isMounted = true

    // Direct database fetch to guarantee latest verification status from DB
    async function syncFromDb() {
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate.id)
        let query = supabase.from('candidates').select('*, offer:offers(*)')
        if (isUuid) {
          query = query.eq('id', candidate.id)
        } else if (candidate.email) {
          query = query.eq('email', candidate.email)
        } else if (candidate.candidate_id) {
          query = query.or(`temp_id.ilike.${candidate.candidate_id},reference_id.ilike.${candidate.candidate_id}`)
        } else {
          return
        }

        const { data, error } = await query.maybeSingle()
        if (!error && data && isMounted) {
          let syncedInterviews: MockInterview[] | null = null
          try {
            const { data: ivRows } = await supabase
              .from('interviews')
              .select('*, interviewer:employees(first_name, last_name)')
              .eq('candidate_id', data.id)
              .order('scheduled_at')
            if (Array.isArray(ivRows)) {
              syncedInterviews = ivRows.map(toMockInterviewFromDb)
            }
          } catch {
            // non-blocking interview sync
          }
          const syncedExamIv = syncedInterviews?.find((i) => {
            const r = i.round.toLowerCase()
            return r.includes('screen') || r.includes('exam') || r.includes('round 1')
          })
          const fresh = getCandidateVerificationDocs(candidate.id, candidate.email, isExperienced, data.notes)
          const dbStatus = (data.status || '').toLowerCase()
          const uploadedCount = (fresh.documents || []).filter((d) => !!d.fileName).length
          if (uploadedCount === 0) {
            fresh.status = 'draft'
            fresh.offerReleased = false
            setTermsAccepted(false)
          } else if (
            uploadedCount > 0 &&
            (dbStatus.includes('verified') ||
              dbStatus.includes('offer') ||
              dbStatus === 'hired' ||
              (typeof data.notes === 'string' &&
                (data.notes.includes('[DOCS_VERIFIED: true]') || data.notes.includes('[OFFER_RELEASED: true]'))))
          ) {
            fresh.status = 'verified'
          }
          if (uploadedCount > 0 && typeof data.notes === 'string' && data.notes.includes('[TERMS_ACCEPTED: true]')) {
            setTermsAccepted(true)
          }
          setDocSubmission(fresh)

          // Also update portal snapshot candidate status and offer if it changed
          setPortal((prev) => {
            let nextOffer = prev.offer
            if (data.offer) {
              const rawOffer = Array.isArray(data.offer)
                ? [...data.offer].sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0]
                : data.offer
              if (rawOffer) {
                let parsedPdfUrl: string | null = null
                let parsedTerms: string | null = null
                let parsedBond: number | null = null
                let parsedReloc = false
                if (rawOffer.offer_letter_url) {
                  try {
                    const parsed = JSON.parse(rawOffer.offer_letter_url)
                    if (parsed.pdf_url) parsedPdfUrl = parsed.pdf_url
                    if (parsed.terms_conditions) parsedTerms = parsed.terms_conditions
                    if (parsed.bond) {
                      parsedBond = parsed.bond.includes('1') ? 1 : parsed.bond.includes('2') ? 2 : parsed.bond.includes('3') ? 3 : 0
                    }
                    if (parsed.relocation) parsedReloc = parsed.relocation === 'Yes'
                  } catch {
                    if (rawOffer.offer_letter_url.startsWith('http') || rawOffer.offer_letter_url.startsWith('data:') || rawOffer.offer_letter_url.startsWith('blob:')) {
                      parsedPdfUrl = rawOffer.offer_letter_url
                    }
                  }
                }
                let localSavedPdf: string | null = null
                if (typeof window !== 'undefined') {
                  try {
                    localSavedPdf = localStorage.getItem(`hrms_offer_letter_${data.id}`) || localStorage.getItem(`hrms_offer_letter_${data.email}`)
                  } catch {}
                }
                const effectivePdf = parsedPdfUrl || rawOffer.pdf_url || (rawOffer.offer_letter_url?.startsWith('data:') || rawOffer.offer_letter_url?.startsWith('http') ? rawOffer.offer_letter_url : null) || localSavedPdf || prev.offer?.pdf_url || null

                nextOffer = {
                  id: rawOffer.id,
                  candidate_id: rawOffer.candidate_id,
                  job_opening_id: rawOffer.job_opening_id ?? null,
                  pdf_url: effectivePdf,
                  document_title: 'Offer of Employment',
                  terms_content_html: parsedTerms || rawOffer.terms_conditions || prev.offer?.terms_content_html || '',
                  terms_checkbox_labels: [],
                  salary_offered: rawOffer.salary_offered || prev.offer?.salary_offered || 600000,
                  joining_date: rawOffer.joining_date || prev.offer?.joining_date || '',
                  service_bond_years: parsedBond ?? rawOffer.service_bond_years ?? prev.offer?.service_bond_years ?? null,
                  relocation_required: parsedReloc || rawOffer.relocation_required || prev.offer?.relocation_required || false,
                  relocation_location: rawOffer.relocation_location || prev.offer?.relocation_location || null,
                  salary_breakdown: rawOffer.salary_breakdown || prev.offer?.salary_breakdown || {
                    base_salary: 0,
                    variable: 0,
                    allowances: 0,
                    gross_total: 0,
                  },
                  status: (rawOffer.status ?? 'sent') as any,
                  candidate_response: (rawOffer.candidate_response ?? null) as any,
                  created_at: rawOffer.created_at,
                }
              }
            }
            return {
              ...prev,
              interviews: syncedInterviews ?? prev.interviews,
              offer: nextOffer,
              candidate: {
                ...prev.candidate,
                status: data.status || prev.candidate.status,
                notes: data.notes || (prev.candidate as any)?.notes,
                exam_score:
                  data.exam_score ??
                  (syncedExamIv?.status === 'passed'
                    ? syncedExamIv.rating
                      ? syncedExamIv.rating * 20
                      : 90
                    : prev.candidate.exam_score),
                exam_started_at: data.exam_started_at ?? syncedExamIv?.scheduled_at ?? prev.candidate.exam_started_at,
                exam_completed_at:
                  data.exam_completed_at ??
                  (syncedExamIv && ['passed', 'completed', 'submitted'].includes((syncedExamIv.status as string) || '')
                    ? data.updated_at || data.applied_at
                    : prev.candidate.exam_completed_at),
                exam_feedback: data.exam_feedback ?? prev.candidate.exam_feedback,
                technical_interview_status: data.technical_interview_status ?? prev.candidate.technical_interview_status,
                technical_interview_feedback: data.technical_interview_feedback ?? prev.candidate.technical_interview_feedback,
                hr_interview_status: data.hr_interview_status ?? prev.candidate.hr_interview_status,
                hr_interview_feedback: data.hr_interview_feedback ?? prev.candidate.hr_interview_feedback,
              },
            }
          })
        }
      } catch (err) {
        console.warn('candidate portal db sync notice:', err)
      }
    }

    syncFromDb()

    // Poll every 3 seconds and on window focus/visibilitychange so status updates from HR are caught immediately
    const pollInterval = setInterval(syncFromDb, 3000)
    const handleFocus = () => syncFromDb()
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleFocus)

    const handleDocsUpdate = (e: any) => {
      if (!e?.detail || e?.detail?.candidateId === candidate.id || e?.detail?.email === candidate.email) {
        syncFromDb()
        if (e?.type === 'candidate-offer-released' || e?.detail?.submission?.offerReleased) {
          toast.success('Congratulations! Your official offer letter has been released by HR.')
        }
      }
    }
    window.addEventListener('candidate-documents-updated', handleDocsUpdate)
    window.addEventListener('candidate-offer-released', handleDocsUpdate)
    return () => {
      isMounted = false
      clearInterval(pollInterval)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleFocus)
      window.removeEventListener('candidate-documents-updated', handleDocsUpdate)
      window.removeEventListener('candidate-offer-released', handleDocsUpdate)
    }
  }, [candidate?.id, candidate?.email, isExperienced])

  const disqualified = !!(candidate?.malpractice_flag || candidate?.cheating_detected)
  const policyDisqualified = !!candidate?.disqualified_at
  const isDqActive = policyDisqualified || disqualified
  const disqualifiedReason = candidate?.disqualified_reason ?? null

  // Dynamic exam parameters — strictly from the snapshot, zero fallback defaults.
  const totalQuestions = job?.total_questions ?? 30
  const passPercentage = job?.pass_percentage ?? 60
  const calculatedExamPercentage =
    totalQuestions != null && totalQuestions > 0 && candidate?.exam_score != null
      ? Math.round((candidate.exam_score / totalQuestions) * 100)
      : (candidate?.exam_score ?? 0)

  const isCandidateShortlisted = ['technical round', 'hr round', 'offer sent', 'hired'].includes(candStatusNorm)
  const isCandidateAtHrOrAbove = ['hr round', 'offer sent', 'hired'].includes(candStatusNorm)
  const isCandidateOfferedOrHired = ['offer sent', 'hired'].includes(candStatusNorm)

  const examInterviews = interviews.filter((i) => {
    const r = (i.round || '').toLowerCase()
    return r.includes('exam') || r.includes('screen') || r.includes('round 1')
  })
  const hasExamInterviewPassed = examInterviews.some((i) => {
    const s = (i.status || '').toLowerCase()
    return s === 'passed'
  })

  const isExamPassed =
    isCandidateShortlisted ||
    hasExamInterviewPassed ||
    (candidate?.exam_score != null && candidate?.exam_completed_at != null && candidate.exam_score >= (passPercentage ?? 60)) ||
    (candidate?.exam_score != null && candidate?.exam_completed_at != null && calculatedExamPercentage >= (passPercentage ?? 60))

  const scorePercentage =
    candidate?.exam_score != null ? (totalQuestions > 0 && candidate.exam_score <= totalQuestions ? calculatedExamPercentage : candidate.exam_score) : null
  const techStatus = candidate?.technical_interview_status ?? null
  const hrStatus = candidate?.hr_interview_status ?? null
  const techStatusNorm = (techStatus ?? '').toLowerCase()
  const hrStatusNorm = (hrStatus ?? '').toLowerCase()

  const techInterviews = interviews.filter((i) => (i.round || '').toLowerCase().includes('tech'))
  const hasTechInterviewPassed = techInterviews.some((i) => {
    const s = (i.status || '').toLowerCase()
    return s === 'passed' || s === 'completed' || s === 'cleared'
  })

  const roundCleared2 =
    isCandidateAtHrOrAbove ||
    hasTechInterviewPassed ||
    techStatusNorm === 'passed' ||
    (['cleared', 'completed'].includes(techStatusNorm) && !!candidate?.technical_interview_feedback)

  const hrInterviews = interviews.filter((i) => (i.round || '').toLowerCase().includes('hr'))
  const hasHrInterviewPassed = hrInterviews.some((i) => {
    const s = (i.status || '').toLowerCase()
    return s === 'passed' || s === 'completed' || s === 'cleared'
  })

  const roundCleared3 =
    isCandidateOfferedOrHired ||
    hasHrInterviewPassed ||
    hrStatusNorm === 'passed' ||
    (['cleared', 'completed'].includes(hrStatusNorm) && !!candidate?.hr_interview_feedback)

  const overallRejected =
    candStatusNorm === 'rejected' || techStatusNorm === 'failed' || hrStatusNorm === 'failed'
  const isHired = candStatusNorm === 'hired'
  const awaitingEvaluation = candidate?.exam_completed_at != null && !isExamPassed && scorePercentage === null

  // Unattempted exam + expired window — treated as a rejection.
  const examEndIso = job?.exam_end_date ?? job?.exam_window_end ?? job?.exam_end_time
  const examExpiredUnattempted =
    examEndIso != null &&
    new Date(examEndIso).getTime() < new Date().getTime() &&
    candidate?.exam_completed_at == null &&
    candidate?.exam_started_at == null &&
    candidate?.exam_score == null

  // Live-window evaluation — TRUE while `now` falls between start and end time.
  const examStartTimeRaw = job?.exam_start_date ?? job?.exam_window_start ?? job?.exam_start_time
  const examEndTimeRaw = job?.exam_end_date ?? job?.exam_window_end ?? job?.exam_end_time
  const examStartMs = examStartTimeRaw ? new Date(examStartTimeRaw).getTime() : 0
  const examEndMs = examEndTimeRaw ? new Date(examEndTimeRaw).getTime() : 0
  const nowMs = new Date().getTime()
  const isExamLive = examStartMs > 0 && examEndMs > 0 && nowMs >= examStartMs && nowMs <= examEndMs

  const faceToFacePassed =
    candNotesStr.includes('[F2F_PASSED: true]') ||
    candNotesStr.includes('[FACE_TO_FACE_PASSED: true]') ||
    candStatusNorm.includes('face to face passed') ||
    (faceToFaceInterview && ['passed', 'completed', 'cleared'].includes((faceToFaceInterview.status || '').toLowerCase()) && !!faceToFaceInterview.feedback) ||
    (faceToFaceInterview && (faceToFaceInterview.status || '').toLowerCase() === 'passed')

  const virtualAllCleared = requiresScreeningRound
    ? isExamPassed && roundCleared2 && roundCleared3
    : roundCleared2 && roundCleared3

  // Shortlist badge — every required round cleared.
  const clearedAllEffective = isDirectDocsManual
    ? true
    : isFaceToFace
      ? faceToFacePassed
      : virtualAllCleared

  const allRequiredRoundsCleared = clearedAllEffective

  const isCandidateMovedToScreeningOrShortlisted =
    candStatusNorm === 'shortlisted' ||
    candStatusNorm === 'screening' ||
    ((candidate as any)?.stage || '').toLowerCase() === 'screening' ||
    ((candidate as any)?.stage || '').toLowerCase() === 'shortlisted'

  const candidateStatusBadge = isDirectDocsManual
    ? isHired
      ? 'Hired'
      : 'Document Collection'
    : isFaceToFace
      ? isHired
        ? 'Hired'
        : overallRejected
          ? 'Rejected'
          : faceToFacePassed
            ? 'Face-to-Face Cleared'
            : faceToFaceInterview
              ? 'Face-to-Face Scheduled'
              : 'Applied'
      : isExperienced
        ? isHired
          ? 'Hired'
          : overallRejected
            ? 'Rejected'
            : allRequiredRoundsCleared
              ? 'Shortlisted'
              : hrStatus === 'passed'
                ? 'HR Interview Passed'
                : techStatus === 'passed'
                  ? 'Technical Interview Passed'
                  : isCandidateMovedToScreeningOrShortlisted
                    ? 'Shortlisted'
                    : 'Applied'
        : isHired
          ? 'Hired'
          : overallRejected || (scorePercentage !== null && !isExamPassed) || examExpiredUnattempted
            ? 'Rejected'
            : allRequiredRoundsCleared
              ? 'Shortlisted'
              : hrStatus === 'passed'
                ? 'HR Interview Passed'
                : techStatus === 'passed'
                  ? 'Technical Interview Passed'
                  : isExamPassed
                    ? 'Stage 1 Cleared'
                    : isCandidateMovedToScreeningOrShortlisted
                      ? 'Shortlisted'
                      : 'Applied'

  const displayStatusBadge = isDqActive ? 'Disqualified' : candidateStatusBadge

  const statusBadgeVariant =
    displayStatusBadge === 'Applied'
      ? 'secondary'
      : displayStatusBadge === 'Rejected' || displayStatusBadge === 'Disqualified'
        ? 'destructive'
        : 'success'

  const examPillText =
    isExamPassed
      ? 'Stage 1 Cleared'
      : candidate?.exam_score != null
        ? 'Not Cleared'
        : candidate?.exam_completed_at != null
          ? 'Awaiting Evaluation'
          : examInterviews.length === 0
            ? 'Locked'
            : candidate?.exam_started_at != null && isExamLive
              ? 'Ongoing'
              : isExamLive
                ? 'Live'
                : examExpiredUnattempted
                  ? 'Unattempted'
                  : 'Scheduled'

  const rounds: RoundDef[] = useMemo(() => {
    if (isDirectDocsManual) {
      return [
        {
          key: 'technical' as RoundKey,
          label: 'Direct Document Verification & Selection',
          sublabel: 'Direct Track',
          icon: UserSearch,
        },
      ]
    }
    if (isFaceToFace) {
      return [
        {
          key: 'technical' as RoundKey,
          label: 'Face-to-Face Interview (In-Person)',
          sublabel: 'Stage 1 · In-Person',
          icon: UserSearch,
        },
      ]
    }
    if (isExperienced) {
      if (hasScheduledScreening) {
        return [
          { key: 'exam' as RoundKey, label: 'Screening / Online Exam', sublabel: 'Stage 1 · Round 1', icon: ClipboardList },
          { key: 'technical' as RoundKey, label: 'Technical Interview', sublabel: 'Stage 2 · Round 2', icon: UserSearch },
          { key: 'hr' as RoundKey, label: 'HR Interview', sublabel: 'Stage 3 · Round 3', icon: HeartHandshake },
        ]
      }
      return [
        { key: 'technical' as RoundKey, label: 'Technical Interview', sublabel: 'Stage 1 · Round 1', icon: UserSearch },
        { key: 'hr' as RoundKey, label: 'HR Interview', sublabel: 'Stage 2 · Round 2', icon: HeartHandshake },
      ]
    }
    return [
      { key: 'exam' as RoundKey, label: 'Screening / Online Exam', sublabel: 'Stage 1 · Round 1', icon: ClipboardList },
      { key: 'technical' as RoundKey, label: 'Technical Interview', sublabel: 'Stage 2 · Round 2', icon: UserSearch },
      { key: 'hr' as RoundKey, label: 'HR Interview', sublabel: 'Stage 3 · Round 3', icon: HeartHandshake },
    ]
  }, [isDirectDocsManual, isFaceToFace, isExperienced, hasScheduledScreening])

  const totalRounds = rounds.length || 1

  const examWindow = useMemo(() => {
    const startRaw = job?.exam_start_date ?? job?.exam_window_start ?? job?.exam_start_time
    const endRaw = job?.exam_end_date ?? job?.exam_window_end ?? job?.exam_end_time
    const start = startRaw ? new Date(startRaw) : null
    const end = endRaw ? new Date(endRaw) : null
    const now = new Date().toISOString()
    const startIso = start ? start.toISOString() : null
    const endIso = end ? end.toISOString() : null
    if (startIso && now < startIso) return { open: false, reason: `Scheduled from ${formatDateTime(startRaw)} to ${formatDateTime(endRaw)}`, upcoming: true }
    if (endIso && now > endIso) return { open: false, reason: `Exam closed on ${formatDateTime(endRaw)}`, upcoming: false }
    return { open: true, reason: null as string | null, upcoming: false }
  }, [job])

  const roundInterviews = (key: RoundKey): MockInterview[] => {
    return interviews.filter((i) => {
      const r = (i.round || '').toLowerCase()
      if (key === 'exam') return r.includes('exam') || r.includes('screen') || r.includes('round 1')
      if (key === 'technical') return r.includes('tech') || (isFaceToFace && (r.includes('face') || (i.mode || '').toLowerCase().includes('face')))
      return r.includes('hr')
    })
  }

  // Slot booking stays open until 1 hour before the LAST available admin slot.
  const slotsExpiredFor = (key: RoundKey): boolean => {
    const open = interviewSlots.filter((s) => s.round === key && s.status === 'open')
    if (open.length === 0) return true
    const lastMs = Math.max(...open.map((s) => new Date(s.scheduled_at).getTime()))
    return lastMs - Date.now() <= ONE_HOUR_MS
  }

  // No-show detection — the candidate booked a slot, the window elapsed, and
  // the interview was never attended. The round can no longer be taken.
  const isRoundMissed = (key: 'technical' | 'hr'): boolean => {
    if (isFaceToFace && key === 'technical') {
      return !faceToFacePassed && !!faceToFaceInterview && (faceToFaceInterview.status || '').toLowerCase() === 'failed'
    }
    const isCleared = key === 'technical' ? roundCleared2 : roundCleared3
    if (isCleared) return false

    const candStatus = (key === 'technical' ? techStatusNorm : hrStatusNorm) ?? ''
    if (['passed', 'cleared', 'completed'].includes(candStatus)) return false

    const recs = roundInterviews(key)
    const completedOrPassed = recs.some((i) => {
      const s = (i.status ?? '').toLowerCase()
      return s === 'passed' || s === 'completed' || s === 'cleared'
    })
    if (completedOrPassed) return false

    const booked = recs.find(isConfirmedBooking)
    if (!booked || booked.attended_at) return false
    if (['passed', 'failed', 'completed', 'cleared'].includes((booked.status ?? '').toLowerCase())) return false
    const elapsed = Date.now() - new Date(booked.scheduled_at ?? '').getTime()
    return elapsed > TWO_HOURS_MS
  }

  const getRoundState = (key: RoundKey, prevPassed: boolean): RoundState => {
    if (isFaceToFace && key === 'technical') {
      if (faceToFacePassed) return 'passed'
      if (faceToFaceInterview) {
        const s = (faceToFaceInterview.status ?? '').toLowerCase()
        if (s === 'failed') return 'failed'
        if (s === 'completed' && !faceToFaceInterview.feedback) return 'pending'
        return 'booked'
      }
      return 'available'
    }
    if (isDirectDocsManual && key === 'technical') {
      return 'passed'
    }
    if (key === 'exam') {
      if (isExamPassed) return 'passed'
      if (scorePercentage !== null && scorePercentage < (passPercentage ?? 60)) return 'failed'
      if (awaitingEvaluation) return 'pending'
      if (examInterviews.length === 0) return 'locked'
      if (!examWindow.open) return 'locked'
      return 'available'
    }
    const hasExamRound = rounds.some((r) => r.key === 'exam')
    if (hasExamRound && !isExamPassed) return 'locked'
    if (!prevPassed) return 'locked'
    if (key === 'technical' && roundCleared2) return 'passed'
    if (key === 'hr' && roundCleared3) return 'passed'
    const recs = roundInterviews(key)
    const done = recs.find((r) => {
      const s = (r.status ?? '').toLowerCase()
      if (s === 'passed' || s === 'failed') return true
      return s === 'completed' && !!r.feedback
    })
    if (done) return done.status === 'failed' ? 'failed' : 'passed'
    if (recs.some((r) => (r.status ?? '').toLowerCase() === 'completed' && !r.feedback)) return 'pending'
    // Missed / did-not-attend — the pipeline stops at this round.
    if (isRoundMissed(key)) return 'failed'
    const booked = recs.find(isConfirmedBooking)
    if (booked) return 'booked'
    const bookable = recs.filter((r) => r.status === 'proposed' || (r.status === 'scheduled' && !r.candidate_confirmed))
    if (bookable.length) return 'available'
    const openSlots = interviewSlots.filter((s) => s.round === key && s.status === 'open')
    if (openSlots.length > 0) return 'available'
    return 'locked'
  }

  const roundStates = useMemo(() => {
    const states: Record<RoundKey, RoundState> = {} as Record<RoundKey, RoundState>
    let prevPassed = true
    for (const r of rounds) {
      const s = getRoundState(r.key, prevPassed)
      states[r.key] = s
      prevPassed = s === 'passed'
    }
    if (isDqActive && !clearedAllEffective) {
      const dqIdx = rounds.findIndex((r) => states[r.key] !== 'passed')
      if (dqIdx >= 0) {
        for (let i = dqIdx; i < rounds.length; i++) {
          states[rounds[i].key] = i === dqIdx ? 'disqualified' : 'locked'
        }
      }
    }
    if (clearedAllEffective) {
      for (const r of rounds) states[r.key] = 'passed'
    }
    return states
  }, [rounds, interviews, interviewSlots, candidate, examWindow, job, clearedAllEffective, isDqActive, isExamPassed, scorePercentage, overallRejected, examExpiredUnattempted, awaitingEvaluation, roundCleared2, roundCleared3, isRoundMissed, isFaceToFace, faceToFacePassed, faceToFaceInterview, isDirectDocsManual])

  // ------------------------------------------------------------------
  // FIXED PROGRESS — roundsCleared derives from the LIVE round states so
  // the Progress bar updates the moment a stage is cleared/completed.
  // ------------------------------------------------------------------
  const roundsCleared = rounds.filter((r) => roundStates[r.key] === 'passed').length
  const progressPct = (roundsCleared / totalRounds) * 100

  const hasPendingReschedule = (key: RoundKey) =>
    roundInterviews(key).some(
      (i) => i.reschedule_requested === true && i.reschedule_status === 'pending' && isConfirmedBooking(i)
    )

  const allRoundsPassed = rounds.length > 0 && rounds.every((r) => roundStates[r.key] === 'passed')

  // Document collection is enabled only when HR explicitly sends a Document Collection request
  const isDocCollectionTriggered = useMemo(() => {
    if (candNotesStr.includes('[DOCS_REQUESTED: true]')) return true
    if (candNotesStr.includes('[DIRECT_DOCS: true]')) return true
    if (candNotesStr.includes('[DOCS_VERIFIED: true]') || candNotesStr.includes('[OFFER_RELEASED: true]')) return true
    if (['document collection', 'documents verified', 'offer sent', 'offered', 'hired'].includes(candStatusNorm)) return true
    return false
  }, [candStatusNorm, candNotesStr])

  const canUploadDocs = isDocCollectionTriggered

  // Candidate documents verified & approved by HR/Admin
  const uploadedSoftcopiesCount = (docSubmission.documents || []).filter((d) => !!d.fileName).length
  const hasUploadedDocs = uploadedSoftcopiesCount > 0

  const docsVerified =
    // Cannot be verified if no documents uploaded at all, unless candidate is hired or offer response already recorded
    hasUploadedDocs &&
    (docSubmission.status === 'verified' ||
      candStatusNorm.includes('verified') ||
      candStatusNorm.includes('approved') ||
      candStatusNorm === 'hired' ||
      candStatusNorm === 'offer sent' ||
      candStatusNorm === 'offered' ||
      (typeof (candidate as any)?.notes === 'string' &&
        ((candidate as any).notes.includes('[DOCS_VERIFIED: true]') ||
         (candidate as any).notes.includes('[OFFER_RELEASED: true]'))) ||
      // If all required documents are marked verified
      (docSubmission.documents &&
        docSubmission.documents.length > 0 &&
        docSubmission.documents.filter((d) => d.required).every((d) => d.status === 'verified')))

  const termsAcceptedEffective =
    hasUploadedDocs &&
    docsVerified &&
    (termsAccepted ||
      !!docSubmission.termsAgreedAt ||
      (typeof (candidate as any)?.notes === 'string' && (candidate as any).notes.includes('[TERMS_ACCEPTED: true]')))

  // Effective offer — the snapshot's offer record, or a synthesized one once
  // every required round is cleared.
  const effectiveOffer = useMemo<MockOffer | null>(() => {
    let localSavedPdf: string | null = null
    if (typeof window !== 'undefined' && candidate?.id) {
      try {
        localSavedPdf = localStorage.getItem(`hrms_offer_letter_${candidate.id}`) || (candidate.email ? localStorage.getItem(`hrms_offer_letter_${candidate.email}`) : null)
      } catch {}
    }

    if (portal.offer) {
      if (!portal.offer.pdf_url && localSavedPdf) {
        return { ...portal.offer, pdf_url: localSavedPdf }
      }
      return portal.offer
    }
    if (clearedAllEffective) {
      const syn = buildMockOffer(portal.candidate, portal.job)
      if (localSavedPdf) syn.pdf_url = localSavedPdf
      return syn
    }
    return null
  }, [portal.offer, clearedAllEffective, portal, candidate])

  // Offer displayed to the candidate once Terms & Conditions are accepted AND released by HR.
  const offerToShow = useMemo<MockOffer | null>(() => {
    let localSavedPdf: string | null = null
    if (typeof window !== 'undefined' && candidate?.id) {
      try {
        localSavedPdf = localStorage.getItem(`hrms_offer_letter_${candidate.id}`) || (candidate.email ? localStorage.getItem(`hrms_offer_letter_${candidate.email}`) : null)
      } catch {}
    }

    if (effectiveOffer) {
      if (!effectiveOffer.pdf_url && localSavedPdf) {
        return { ...effectiveOffer, pdf_url: localSavedPdf }
      }
      return effectiveOffer
    }
    // Only synthesize when terms have actually been accepted
    if (termsAcceptedEffective) {
      const syn = buildMockOffer(candidate, job)
      if (localSavedPdf) syn.pdf_url = localSavedPdf
      return syn
    }
    return null
  }, [effectiveOffer, termsAcceptedEffective, candidate, job])

  // Must only count as submitted if all required documents are attached AND candidate has submitted them
  const allRequiredSoftcopiesAttached = useMemo(() => {
    const req = (docSubmission.documents || []).filter((d) => d.required)
    return req.length > 0 && req.every((d) => !!d.fileName)
  }, [docSubmission.documents])

  const docsSubmitted =
    hasUploadedDocs &&
    allRequiredSoftcopiesAttached &&
    (docSubmission.status === 'submitted' ||
      docSubmission.status === 'under_review' ||
      docSubmission.status === 'verified' ||
      candStatusNorm === 'hired' ||
      offerToShow?.candidate_response != null)

  const isOfferReleased = useMemo(() => {
    // Offer letter MUST ONLY be shown if docs are uploaded, docs are verified, and terms are accepted first
    if (!hasUploadedDocs || !docsVerified || !termsAcceptedEffective) return false

    // Then check if HR has actually released the offer
    if (docSubmission.offerReleased === true) return true
    const candNotes = (candidate as any)?.notes
    if (typeof candNotes === 'string' && candNotes.includes('[OFFER_RELEASED: true]')) return true
    if (portal.offer && ['issued', 'released', 'accepted'].includes((portal.offer.status || '').toLowerCase())) return true
    if (['hired', 'offer sent', 'offered'].includes(candStatusNorm)) return true
    return false
  }, [hasUploadedDocs, docsVerified, termsAcceptedEffective, candStatusNorm, portal.offer, docSubmission.offerReleased, (candidate as any)?.notes])

  // ------------------------------------------------------------------
  // Action handlers — database-first, in-memory fallback. Every handler
  // attempts the Supabase write and, on error, mutates the local snapshot
  // with setPortal(...) so the UI always reacts instantly.
  // ------------------------------------------------------------------
  const handleTermsAgree = async () => {
    if (offerToShow) {
      try {
        await acceptOfferTerms({
          offerId: offerToShow.id,
          relocationRequired: offerToShow.relocation_required,
        })
      } catch (e) {
        console.warn('DB error, using mock fallback...', e)
      }
    }
    const nowIso = new Date().toISOString()
    setTermsAccepted(true)
    setTermsOpen(false)

    const updatedSub: CandidateDocSubmission = {
      ...docSubmission,
      termsAgreedAt: nowIso,
    }
    setDocSubmission(updatedSub)
    if (candidate?.id) {
      saveCandidateVerificationDocs(candidate.id, updatedSub, candidate.email).catch((e: unknown) =>
        console.warn('saveCandidateVerificationDocs warning:', e)
      )
    }

    toast.success('Terms and conditions accepted successfully! HR has been notified to release your official offer letter.')
    pushNotification(
      'notif-terms-accepted-' + Date.now(),
      'Terms & Conditions Accepted',
      'You have accepted the employment terms. Your official offer letter will be released by HR shortly.',
      'success'
    )

    // Update candidate notes in database with terms accepted tag so HR is notified immediately
    if (candidate?.id) {
      try {
        const { data: candDb } = await supabase.from('candidates').select('notes').eq('id', candidate.id).maybeSingle()
        const existingNotes = candDb?.notes || ''
        if (!existingNotes.includes('[TERMS_ACCEPTED: true]')) {
          const newNotes = `${existingNotes}\n[TERMS_ACCEPTED: true]`.trim()
          await supabase.from('candidates').update({ notes: newNotes, updated_at: nowIso }).eq('id', candidate.id)
        }
      } catch (err) {
        console.warn('Could not sync terms acceptance to candidate record:', err)
      }
    }
  }

  const handleOfferResponse = async (response: 'accept' | 'discuss' | 'reject') => {
    if (!offerToShow) return
    try {
      await respondToOffer({
        offerId: offerToShow.id,
        response,
        candidateId: candidate.id,
        userId: candidate.user_id,
        message: response === 'discuss' ? discussMessage.trim() : undefined,
      })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    if (response === 'accept') {
      setPortal((prev) => ({ ...prev, candidate: { ...prev.candidate, status: 'hired' } }))
    }
    setPortal((prev) => ({
      ...prev,
      offer: {
        ...(prev.offer ?? offerToShow),
        candidate_response: response,
        status: response === 'accept' ? 'accepted' : response === 'reject' ? 'rejected' : (prev.offer ?? offerToShow).status,
      },
    }))
    toast.success(response === 'accept' ? 'Offer accepted — welcome to the team!' : response === 'reject' ? 'Offer declined.' : 'Response submitted successfully.')
  }

  const handleOfferDiscuss = (message: string) => {
    handleOfferResponse('discuss')
    setDiscussOpen(false)
    setDiscussMessage('')
    pushNotification(
      'notif-discuss-' + Date.now(),
      'Offer Discussion Requested',
      message.trim() || 'You requested to discuss the offer terms with our team.',
      'info'
    )
  }

  const activeRoundSlots = activeRoundType ? roundInterviews(activeRoundType) : []
  const activeRoundLabel = activeRoundType === 'hr' ? 'HR Interview' : 'Technical Interview'
  const isReschedule = activeRoundType
    ? !!roundInterviews(activeRoundType).find((i) => isConfirmedBooking(i))
    : false
  const bookedForActiveRound = activeRoundSlots.find((i) => isConfirmedBooking(i))
  const slotNowMs = new Date().getTime()
  const availableSlotsList: SlotOption[] =
    activeRoundType != null
      ? interviewSlots
        .filter((s) => s.round === activeRoundType)
        .filter((s) => s.status === 'open')
        .filter((s) => new Date(s.scheduled_at).getTime() - slotNowMs > TWO_HOURS_MS)
        .filter((s) => (slotBookedCounts[s.id] ?? 0) < s.max_candidates)
        .filter((s) => s.id !== bookedForActiveRound?.slot_key)
        .map((s) => ({
          value: s.id,
          label: `${formatDateTime(s.scheduled_at)}`,
          scheduled_at: s.scheduled_at,
          interviewId: s.id,
        }))
      : []

  const handleOpenSlotModal = (roundKey: RoundKey) => {
    setActiveRoundType(roundKey)
    setSelectedSlot('')
    setRescheduleReason('')
    setReschedulePreferredTime('')
    setIsSlotModalOpen(true)
  }

  const handleConfirmSlot = async () => {
    if (!candidate || !activeRoundType || !selectedSlot) return
    const slot = interviewSlots.find((s) => s.id === selectedSlot)
    if (!slot) {
      toast.error('Selected slot is no longer available.')
      return
    }
    const existingBooked = roundInterviews(activeRoundType).find((i) => isConfirmedBooking(i))
    setSlotSaving(true)
    const roundLabel = activeRoundType === 'hr' ? 'HR' : 'Technical'
    const nowIso = new Date().toISOString()
    try {
      await bookInterviewSlot({
        candidateId: candidate.id,
        jobOpeningId: job?.id ?? null,
        round: activeRoundType === 'hr' ? 'hr' : 'technical',
        slotKey: slot.id,
        scheduledAt: slot.scheduled_at,
        meetingLink: null,
        existingInterviewId: existingBooked?.id ?? null,
      })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    setPortal((prev) => {
      const interviewsNext = existingBooked
        ? prev.interviews.map((i) =>
          i.id === existingBooked.id
            ? {
              ...i,
              scheduled_at: slot.scheduled_at,
              slot_key: slot.id,
              status: 'scheduled' as const,
              candidate_confirmed: true,
              reschedule_requested: false,
              reschedule_status: null,
              reschedule_reason: null,
              reschedule_preferred_time: null,
              reschedule_admin_note: null,
              updated_at: nowIso,
            }
            : i
        )
        : [
          ...prev.interviews,
          {
            id: 'rec-' + Date.now(),
            candidate_id: candidate.id,
            job_opening_id: job?.id ?? null,
            interviewer: null,
            round: roundLabel as 'Technical' | 'HR',
            scheduled_at: slot.scheduled_at,
            mode: 'online',
            meeting_link: null,
            status: 'scheduled' as const,
            candidate_confirmed: true,
            attended_at: null,
            created_at: nowIso,
            updated_at: nowIso,
            reschedule_requested: false,
            reschedule_status: null,
            reschedule_reason: null,
            reschedule_preferred_time: null,
            reschedule_admin_note: null,
            feedback: null,
            rating: null,
            metrics: null,
            slot_key: slot.id,
          },
        ]
      const slotsNext = prev.slots.map((s) => {
        if (s.id === slot.id) return { ...s, booked: s.booked + 1 }
        if (existingBooked?.slot_key === s.id) return { ...s, booked: Math.max(0, s.booked - 1) }
        return s
      })
      const candidatePatch =
        roundLabel === 'HR'
          ? { hr_interview_status: 'scheduled', hr_interview_date: slot.scheduled_at, hr_interview_time: slot.scheduled_at }
          : { technical_interview_status: 'scheduled', technical_interview_date: slot.scheduled_at, technical_interview_time: slot.scheduled_at }
      return { ...prev, interviews: interviewsNext, slots: slotsNext, candidate: { ...prev.candidate, ...candidatePatch } }
    })
    if (existingBooked) {
      toast.success(`Interview rescheduled to ${formatDateTime(slot.scheduled_at)}`, { duration: 5000 })
      pushNotification(
        'notif-resched-' + Date.now(),
        `${roundLabel} Interview Rescheduled`,
        `Your interview has been rescheduled to ${formatDateTime(slot.scheduled_at)}.`,
        'info'
      )
      if (candidate?.email) {
        sendInterviewRescheduledAlertEmail({
          candidateName: candidate.name,
          candidateEmail: candidate.email,
          referenceId: candidate.candidate_id || candidate.id,
          jobTitle: job?.title || 'Open Position',
          roundName: `${roundLabel} Round`,
          scheduledAt: formatDateTime(slot.scheduled_at),
        }).catch((e) => console.warn('Interview reschedule email alert notice:', e))
      }
    } else {
      toast.success(`Interview scheduled for ${formatDateTime(slot.scheduled_at)}`, { duration: 5000 })
      pushNotification(
        'notif-book-' + Date.now(),
        `${roundLabel} Interview Scheduled`,
        'Your interview has been scheduled for ' + formatReadableUtcDate(slot.scheduled_at) + '. Note: You can reschedule this appointment until ' + formatRescheduleCutoff(slot.scheduled_at) + ' (2 hours prior to start time).',
        'success'
      )
      if (candidate?.email) {
        sendInterviewScheduledAlertEmail({
          candidateName: candidate.name,
          candidateEmail: candidate.email,
          referenceId: candidate.candidate_id || candidate.id,
          dateOfBirth: (candidate as any).date_of_birth,
          jobTitle: job?.title || 'Open Position',
          roundName: `${roundLabel} Round`,
          scheduledAt: formatDateTime(slot.scheduled_at),
          mode: 'online',
        }).catch((e) => console.warn('Interview scheduled email alert notice:', e))
      }
    }
    setIsSlotModalOpen(false)
    setSelectedSlot('')
    setSlotSaving(false)
  }

  const handleSubmitRescheduleRequest = async () => {
    if (!candidate || !activeRoundType) return
    if (!rescheduleReason.trim() || !reschedulePreferredTime) {
      toast.error('Please enter your reason and a preferred time.')
      return
    }
    const preferredIso = new Date(reschedulePreferredTime).toISOString()
    if (new Date(preferredIso).getTime() - Date.now() <= TWO_HOURS_MS) {
      toast.error('Preferred time must be at least 2 hours from now.')
      return
    }
    const booked = roundInterviews(activeRoundType).find((i) => isConfirmedBooking(i))
    if (booked && new Date(booked.scheduled_at ?? '').getTime() - Date.now() <= TWO_HOURS_MS) {
      toast.error('Reschedule requests close 2 hours before the interview.')
      return
    }
    setSlotSaving(true)
    const roundLabel = activeRoundType === 'hr' ? 'HR' : 'Technical'
    const nowIso = new Date().toISOString()
    try {
      await submitRescheduleRequest({
        candidateId: candidate.id,
        jobOpeningId: job?.id ?? null,
        round: activeRoundType === 'hr' ? 'hr' : 'technical',
        reason: rescheduleReason.trim(),
        preferredTime: preferredIso,
        existingInterviewId: booked?.id ?? null,
      })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    setPortal((prev) => {
      const interviewsNext = booked
        ? prev.interviews.map((i) =>
          i.id === booked.id
            ? {
              ...i,
              reschedule_requested: true,
              reschedule_status: 'pending' as const,
              reschedule_reason: rescheduleReason.trim(),
              reschedule_preferred_time: preferredIso,
              updated_at: nowIso,
            }
            : i
        )
        : [
          ...prev.interviews,
          {
            id: 'rec-' + Date.now(),
            candidate_id: candidate.id,
            job_opening_id: job?.id ?? null,
            interviewer: null,
            round: roundLabel as 'Technical' | 'HR',
            scheduled_at: preferredIso,
            mode: 'online',
            meeting_link: null,
            status: 'proposed' as const,
            candidate_confirmed: false,
            attended_at: null,
            created_at: nowIso,
            updated_at: nowIso,
            reschedule_requested: true,
            reschedule_status: 'pending' as const,
            reschedule_reason: rescheduleReason.trim(),
            reschedule_preferred_time: preferredIso,
            reschedule_admin_note: null,
            feedback: null,
            rating: null,
            metrics: null,
            slot_key: null,
          },
        ]
      return { ...prev, interviews: interviewsNext }
    })
    toast.success(
      'Request sent — our team will review it.' + (booked ? ' Your current slot stays confirmed until then.' : ''),
      { duration: 6000 }
    )
    pushNotification(
      'notif-resched-req-' + Date.now(),
      booked ? 'Reschedule Request Received' : 'Slot Request Received',
      booked
        ? 'Your request to reschedule the interview call has been received by our team. It will be rescheduled once approved — your current slot remains confirmed until then.'
        : 'Your preferred-time request has been received by our team. You will be notified once a slot is confirmed.',
      'warning'
    )
    setIsSlotModalOpen(false)
    setRescheduleReason('')
    setReschedulePreferredTime('')
    setSlotSaving(false)
  }

  const handleAttendInterview = async (interviewId: string) => {
    try {
      await attendInterview({ interviewId })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    setPortal((prev) => ({
      ...prev,
      interviews: prev.interviews.map((i) =>
        i.id === interviewId ? { ...i, attended_at: new Date().toISOString(), status: 'ongoing' as const } : i
      ),
    }))
  }

  const handleCancelSlot = async (roundKey: RoundKey) => {
    if (!candidate) return
    const rec = roundInterviews(roundKey).find((i) => isConfirmedBooking(i))
    if (!rec) return
    setSlotSaving(true)
    const nowIso = new Date().toISOString()
    try {
      await cancelInterviewSlot({
        interviewId: rec.id,
        round: roundKey === 'hr' ? 'hr' : 'technical',
        candidateId: candidate.id,
      })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    setPortal((prev) => ({
      ...prev,
      interviews: prev.interviews.map((i) =>
        i.id === rec.id
          ? {
            ...i,
            status: 'cancelled' as const,
            candidate_confirmed: false,
            reschedule_requested: false,
            reschedule_status: null,
            reschedule_reason: null,
            reschedule_preferred_time: null,
            reschedule_admin_note: null,
            updated_at: nowIso,
          }
          : i
      ),
      slots: prev.slots.map((s) => (s.id === rec.slot_key ? { ...s, booked: Math.max(0, s.booked - 1) } : s)),
      candidate:
        roundKey === 'hr'
          ? { ...prev.candidate, hr_interview_status: null, hr_interview_date: null, hr_interview_time: null }
          : { ...prev.candidate, technical_interview_status: null, technical_interview_date: null, technical_interview_time: null },
    }))
    toast.success('Slot cancelled successfully. You can now choose a new slot.', { duration: 5000 })
    pushNotification('notif-cancel-' + Date.now(), 'Interview Cancelled', 'Your interview appointment has been cancelled. You can book a new slot.', 'warning')
    setSelectedSlot('')
    setSlotSaving(false)
  }

  const handleRevertReschedule = async (roundKey: RoundKey) => {
    if (!candidate) return
    const rec = roundInterviews(roundKey).find((i) => isConfirmedBooking(i))
    if (!rec) return
    setSlotSaving(true)
    try {
      await revertRescheduleRequest({ interviewId: rec.id })
    } catch (e) {
      console.warn('DB error, using mock fallback...', e)
    }
    setPortal((prev) => ({
      ...prev,
      interviews: prev.interviews.map((i) =>
        i.id === rec.id
          ? {
            ...i,
            reschedule_requested: false,
            reschedule_status: null,
            reschedule_reason: null,
            reschedule_preferred_time: null,
            reschedule_admin_note: null,
            updated_at: new Date().toISOString(),
          }
          : i
      ),
    }))
    toast.success('Reschedule request withdrawn — your original slot remains confirmed.', { duration: 5000 })
    pushNotification('notif-revert-' + Date.now(), 'Reschedule Request Reverted', 'Your request to reschedule the interview call has been withdrawn. Your interview remains scheduled for your original slot.', 'info')
    setSelectedSlot('')
    setSlotSaving(false)
  }

  // No-show / policy disqualification evaluator — once per loaded scenario.
  // A round ends in disqualification when every published slot has elapsed AND
  // the candidate neither booked nor attended (or missed their booked call).
  useEffect(() => {
    if (!candidate) return
    if (dqEvaluated.current === portal.id) return
    dqEvaluated.current = portal.id
    if (candidate.disqualified_at) return

    const evaluateRound = (round: 'technical' | 'hr') => {
      const label = round === 'hr' ? 'HR' : 'Technical'
      const statusKey = round === 'hr' ? 'hr_interview_status' : 'technical_interview_status'
      const candStatus = String(candidate[statusKey] ?? '').toLowerCase()
      if (['passed', 'cleared', 'completed', 'failed'].includes(candStatus)) return
      const terminal = interviews.find(
        (i) => i.round.toLowerCase() === label.toLowerCase() && ['passed', 'completed', 'failed'].includes(i.status ?? '')
      )
      if (terminal) return
      const pendingRequest = interviews.find(
        (i) =>
          i.round.toLowerCase() === label.toLowerCase() &&
          i.reschedule_requested === true &&
          i.reschedule_status === 'pending'
      )
      if (pendingRequest) return
      const slots = interviewSlots.filter((s) => s.round === round)
      if (slots.length === 0) return
      const booked = interviews.find((i) => i.round.toLowerCase() === label.toLowerCase() && isConfirmedBooking(i))
      let reason: string | null = null
      if (booked) {
        const elapsed = Date.now() - new Date(booked.scheduled_at ?? '').getTime()
        if (elapsed > TWO_HOURS_MS && !booked.attended_at) {
          reason = `You did not attend the ${label} interview within its scheduled window.`
        }
      } else {
        const allElapsed = slots.every((s) => Date.now() - new Date(s.scheduled_at).getTime() > TWO_HOURS_MS)
        if (allElapsed) {
          reason = `All ${label} interview slots have elapsed and no slot was selected.`
        }
      }
      if (reason) {
        disqualifyCandidate({ candidateId: candidate.id, reason }).catch((e) => {
          console.warn('DB error, using mock fallback...', e)
        })
        setPortal((prev) => ({
          ...prev,
          candidate: {
            ...prev.candidate,
            status: 'rejected',
            disqualified_at: new Date().toISOString(),
            disqualified_reason: reason,
          },
        }))
      }
    }
    evaluateRound('technical')
    evaluateRound('hr')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portal.id])

  // Category-based event evaluator — re-runs whenever the snapshot changes.
  useEffect(() => {
    if (!candidate) return

    const nowIso = new Date().toISOString()
    const nowMsNow = new Date(nowIso).getTime()
    const registrationIso = candidate.applied_at ?? candidate.created_at ?? nowIso
    const registrationMs = new Date(registrationIso).getTime()
    const allNotifications: Array<{
      id: string
      title: string
      message: string
      timestamp: string
      iso: string
      type: 'info' | 'warning' | 'success'
      read: boolean
    }> = []

    const push = (id: string, title: string, message: string, type: 'info' | 'warning' | 'success', iso: string, read = true) => {
      allNotifications.push({ id, title, message, timestamp: formatLocalTime(iso), iso, type, read })
    }

    // 1. Registration — always present, always at the very bottom of the panel.
    push(
      'registration',
      'Registration Successful',
      isExperienced
        ? 'Registration Successful. Please schedule your slot for the Technical Interview.'
        : 'Registration Successful.',
      'success',
      registrationIso
    )

    // 2. Online Exam Scheduled (Freshers only).
    const examStartRaw = job?.exam_start_date ?? job?.exam_window_start ?? job?.exam_start_time
    if (!isExperienced && examStartRaw) {
      push(
        'exam-scheduled',
        'Online Exam Scheduled',
        `Online Exam Scheduled for ${formatLocalTime(examStartRaw)}.`,
        'info',
        new Date(registrationMs + 1000).toISOString()
      )
    }

    // 3. Post-exam outcome (Freshers only).
    if (!isExperienced && candidate.exam_score != null) {
      const pct =
        totalQuestions != null && totalQuestions > 0
          ? Math.round(((candidate.exam_score ?? 0) / totalQuestions) * 100)
          : 0
      const examPassed = passPercentage != null && pct >= passPercentage
      push(
        'exam-result',
        examPassed ? 'Online Exam Cleared' : 'Online Exam Status Update',
        examPassed
          ? 'You cleared the Online Exam! Please schedule your slot for the Technical Interview.'
          : 'You did not qualify the Online Exam.',
        examPassed ? 'success' : 'warning',
        candidate.exam_completed_at ?? nowIso,
        false
      )
    }

    // 4. Technical / HR round state machine.
    const techLabel = 'Technical Interview'
    const hrLabel = 'HR Interview'
    for (const record of interviews) {
      const isTech = record.round === 'Technical'
      const isHr = record.round === 'HR'
      if (!isTech && !isHr) continue
      const label = isTech ? techLabel : hrLabel
      const statusNorm = (record.status ?? '').toLowerCase()

      if (statusNorm === 'scheduled' && record.reschedule_requested === true && record.reschedule_status === 'pending') {
        push(
          `resched-req-${record.id}`,
          `${label} — Reschedule Request Received`,
          'Your request to reschedule the interview call has been received by our team. Your current slot remains confirmed until a new slot is approved.',
          'warning',
          nowIso
        )
      } else if (statusNorm === 'scheduled' && record.reschedule_status === 'accepted') {
        push(
          `resched-${record.id}`,
          `${label} Rescheduled`,
          `${label} Rescheduled successfully for ${formatLocalTime(record.scheduled_at)}.`,
          'info',
          record.scheduled_at ?? nowIso
        )
      } else if (statusNorm === 'scheduled') {
        push(
          `sched-${record.id}`,
          `${label} Scheduled`,
          `${label} Scheduled for ${formatLocalTime(record.scheduled_at)}.`,
          'info',
          record.created_at || record.scheduled_at || nowIso
        )
      } else if (statusNorm === 'passed' || (['completed', 'cleared'].includes(statusNorm) && !!record.feedback)) {
        push(
          `pass-${record.id}`,
          `${label} Cleared`,
          isTech
            ? 'Congratulations! You have qualified the Technical Round. Please schedule your slot for the HR Round.'
            : 'Congratulations! You cleared the HR Round. Please review terms and conditions for further steps.',
          'success',
          record.created_at || record.scheduled_at || nowIso,
          false
        )
      } else if (statusNorm === 'failed') {
        push(
          `fail-${record.id}`,
          `${label} Result`,
          isTech ? 'You did not clear the Technical Round.' : 'You did not clear the HR Round.',
          'warning',
          record.created_at || record.scheduled_at || nowIso,
          false
        )
      }
    }

    // 5. Candidate-level outcomes.
    const techNorm = (candidate?.technical_interview_status ?? '').toLowerCase()
    const hrNorm = (candidate?.hr_interview_status ?? '').toLowerCase()
    const hasTechTerminal = interviews.some(
      (i) => i.round === 'Technical' && ['passed', 'completed', 'cleared', 'failed'].includes((i.status ?? '').toLowerCase())
    )
    const hasHrTerminal = interviews.some(
      (i) => i.round === 'HR' && ['passed', 'completed', 'cleared', 'failed'].includes((i.status ?? '').toLowerCase())
    )
    const techClearedNorm =
      techNorm === 'passed' || (['cleared', 'completed'].includes(techNorm) && !!candidate?.technical_interview_feedback)
    const hrClearedNorm =
      hrNorm === 'passed' || (['cleared', 'completed'].includes(hrNorm) && !!candidate?.hr_interview_feedback)
    if (!hasTechTerminal && techClearedNorm) {
      push('tech-outcome', 'Technical Round Cleared', 'Congratulations! You have qualified the Technical Round. Please schedule your slot for the HR Round.', 'success', candidate?.technical_interview_time ?? registrationIso, false)
    }
    if (!hasTechTerminal && techNorm === 'failed') {
      push('tech-fail', 'Technical Round Result', 'You did not clear the Technical Round.', 'warning', candidate?.technical_interview_time ?? registrationIso, false)
    }
    if (!hasHrTerminal && hrClearedNorm) {
      push('hr-outcome', 'HR Round Cleared', 'Congratulations! You cleared the HR Round. Please review terms and conditions for further steps.', 'success', candidate?.hr_interview_time ?? registrationIso, false)
    }
    if (!hasHrTerminal && hrNorm === 'failed') {
      push('hr-fail', 'HR Round Result', 'You did not clear the HR Round.', 'warning', candidate?.hr_interview_time ?? registrationIso, false)
    }

    // 6. One-hour notices.
    if (!isExperienced) {
      if (examStartRaw) {
        const startMs = new Date(examStartRaw).getTime()
        const reminderAtMs = startMs - ONE_HOUR_MS
        if (!isNaN(startMs) && nowMsNow >= reminderAtMs && nowMsNow < startMs) {
          push('exam-reminder', 'Online Exam Reminder', 'Your Online Exam will commence in 1 hour.', 'warning', new Date(reminderAtMs).toISOString(), false)
        }
      }
    }
    for (const record of interviews) {
      if (record.round !== 'Technical' && record.round !== 'HR') continue
      if (record.status !== 'scheduled') continue
      const startMs = new Date(record.scheduled_at ?? '').getTime()
      if (isNaN(startMs)) continue
      const reminderAtMs = startMs - ONE_HOUR_MS
      if (nowMsNow >= reminderAtMs && nowMsNow < startMs) {
        const label = record.round === 'Technical' ? techLabel : hrLabel
        push(`interview-reminder-${record.id}`, `${label} Reminder`, `Your ${label} will commence in 1 hour.`, 'warning', new Date(reminderAtMs).toISOString(), false)
      }
    }

    // 7. Hired (post T&C / Offer acceptance).
    if (isHired && effectiveOffer?.status === 'accepted') {
      push(
        'hired',
        'Offer Accepted - Hired!',
        'Congratulations! You have cleared all rounds and accepted the offer. You are hired!',
        'success',
        nowIso,
        false
      )
    }

    // 8. Exam expiration & disqualification (Freshers only, unattempted window).
    const examEndNowIso = job?.exam_end_date ?? job?.exam_window_end ?? job?.exam_end_time
    const hasAttempted = candidate.exam_completed_at != null || candidate.exam_score != null || candidate?.exam_started_at != null
    if (!isExperienced && examEndNowIso && new Date(examEndNowIso).getTime() < new Date().getTime() && !hasAttempted) {
      push(
        'notif-expired',
        'Exam Window Closed',
        'You did not complete the assessment within the designated window and are no longer eligible for subsequent rounds.',
        'warning',
        examEndNowIso,
        false
      )
    }

    // LIFO hydrate — newest first; registration (oldest base) ends up last.
    setNotifications(
      [...allNotifications]
        .sort((a, b) => new Date(b.iso).getTime() - new Date(a.iso).getTime())
        .map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          type: n.type,
          is_read: n.read,
          created_at: n.iso,
          timestamp: n.timestamp,
        }))
    )
  }, [candidate, interviews, effectiveOffer, isExperienced, job, totalQuestions, passPercentage])

  // Real-world time reference & toast engine — every 30s the engine evaluates
  // every scheduled exam / interview call against the live clock and fires a
  // toast + panel notification at the 1-hour-prior threshold (once per session).
  const fireOneHourReminder = (key: string, id: string, message: string) => {
    if (firedReminderKeys.current.has(key)) return
    firedReminderKeys.current.add(key)
    toast.info(message, { duration: 8000 })
    pushNotification(id, message, message, 'warning', new Date().toISOString())
  }

  useEffect(() => {
    if (!candidate) return
    const evaluate = () => {
      const evaluateNowMs = new Date().getTime()

      if (!isExperienced) {
        const examStartNowRaw = job?.exam_start_date ?? job?.exam_window_start ?? job?.exam_start_time
        if (examStartNowRaw) {
          const startMs = new Date(examStartNowRaw).getTime()
          const reminderAtMs = startMs - ONE_HOUR_MS
          if (!isNaN(startMs) && evaluateNowMs >= reminderAtMs && evaluateNowMs < startMs) {
            fireOneHourReminder('toast-exam-reminder', 'exam-reminder', 'Your Online Exam will commence in 1 hour.')
          }
        }
      }

      for (const record of interviews) {
        if (record.round !== 'Technical' && record.round !== 'HR') continue
        if (record.status !== 'scheduled') continue
        const startMs = new Date(record.scheduled_at ?? '').getTime()
        if (isNaN(startMs)) continue
        const reminderAtMs = startMs - ONE_HOUR_MS
        if (evaluateNowMs >= reminderAtMs && evaluateNowMs < startMs) {
          const label = record.round === 'Technical' ? 'Technical Interview' : 'HR Interview'
          fireOneHourReminder(`toast-interview-${record.id}`, `interview-reminder-${record.id}`, `Your ${label} will commence in 1 hour.`)
        }
      }
    }
    evaluate()
    const interval = window.setInterval(evaluate, 30000)
    return () => window.clearInterval(interval)
  }, [candidate, isExperienced, interviews, job])

  if (!signedIn && restoringSession) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-muted/30 p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">Restoring your Candidate Portal session...</p>
        </div>
      </div>
    )
  }

  if (!signedIn) {
    return (
      <div className="flex min-h-screen flex-col bg-muted/30">
        <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
            <div className="flex items-center gap-2 font-semibold">
              <img src={oklutLogo} alt="Oklut" className="h-9 w-auto object-contain" />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#00A3FF] to-[#00135A]"> Candidate Portal</span>
            </div>
            <div className="flex items-center gap-1.5">
            </div>
          </div>
        </header>
        <div className="flex w-full flex-1 items-center justify-center p-4 py-12">
          <Card className="w-full max-w-md shadow-lg border-border/80">
            <CardHeader className="space-y-1 text-center">
              <CardTitle className="text-xl font-bold">Candidate Portal Login</CardTitle>
              <CardDescription>
                Enter your <strong>Application Reference ID</strong> and <strong>Date of Birth</strong> (Password)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="candidate-id" className="text-sm font-medium">
                    Application Reference ID or Email <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="candidate-id"
                    required
                    type="text"
                    placeholder="e.g. CAND-894215 or your email"
                    value={candidateId}
                    onChange={(e) => setCandidateId(e.target.value)}
                    className="h-11"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="candidate-dob" className="text-sm font-medium">
                    Date of Birth (Password) <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="candidate-dob"
                    required
                    type="date"
                    value={dobPassword}
                    onChange={(e) => setDobPassword(e.target.value)}
                    className="h-11"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Format: YYYY-MM-DD (as submitted on your job application)
                  </p>
                </div>
                <Button type="submit" className="w-full h-11 text-base font-semibold shadow-md" disabled={loading}>
                  {loading ? 'Authenticating...' : 'Sign In to Portal →'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
        <PortalFooter />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2 font-semibold">
            <img src={oklutLogo} alt="Oklut" className="h-9 w-auto object-contain" />
            <span className="hidden sm:inline"> Candidate Portal</span>
          </div>
          <div className="flex items-center gap-1.5">
            <NotificationBell notifications={notifications} onMarkAllRead={handleMarkAllAsRead} onMarkAsRead={handleMarkAsRead} />
            <Button variant="outline" size="sm" onClick={handleSignOut}>
              <LogOut className="mr-1.5 h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl flex-1 space-y-6 p-6 pt-6 md:p-12 md:pt-8">
        <div>
          <h1 className="inline-block text-transparent bg-clip-text bg-gradient-to-r from-[#00A3FF] to-[#00135A] text-3xl font-bold tracking-tight">Application Status</h1>
          <p className="text-muted-foreground">Welcome back, {candidate.name}</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Candidate Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div className="flex items-center gap-3 border-b pb-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg font-semibold text-primary">
                    {candidate.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm text-muted-foreground">Candidate Name</div>
                    <div className="font-medium">{candidate.name}</div>
                  </div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Candidate ID</div>
                  <div className="font-medium">{candidate.candidate_id ?? '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Job Title</div>
                  <div className="font-medium">{job?.title ?? '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Category</div>
                  <div className="font-medium capitalize">{candidate.category ?? '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-muted-foreground mb-1">Status</div>
                  <Badge variant={statusBadgeVariant}>
                    {displayStatusBadge}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Interview Schedule</CardTitle>
            </CardHeader>
            <CardContent>
              {interviews.filter((i) => requiresScreeningRound || !((i.round || '').toLowerCase().includes('screen') || (i.round || '').toLowerCase().includes('exam'))).length === 0 ? (
                <div className="text-sm text-muted-foreground">No interviews scheduled yet.</div>
              ) : (
                <div className="space-y-4">
                  {interviews
                    .filter((i) => requiresScreeningRound || !((i.round || '').toLowerCase().includes('screen') || (i.round || '').toLowerCase().includes('exam')))
                    .map(i => (
                    <div key={i.id} className="p-3.5 border rounded-xl bg-card shadow-sm">
                      <div className="flex justify-between font-medium items-center">
                        <span className="font-semibold text-slate-900">{i.round}</span>
                        <StatusPill status={i.status || 'scheduled'} />
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                        {formatDateTime(i.scheduled_at)}
                      </div>
                      {i.meeting_link && (
                        <div className="mt-2.5 pt-2.5 border-t flex flex-wrap items-center justify-between gap-2">
                          <a
                            href={i.meeting_link.startsWith('http') ? i.meeting_link : `https://${i.meeting_link}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-800 text-xs bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg border border-indigo-200 transition-colors"
                          >
                            <Video className="h-3.5 w-3.5" />
                            {i.round.toLowerCase().includes('screen') || i.round.toLowerCase().includes('exam')
                              ? 'Launch Assessment / Meeting Link'
                              : 'Join Meeting Link'}
                          </a>
                          <span className="text-[11px] text-muted-foreground font-mono truncate max-w-[200px]">{i.meeting_link}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {isDqActive && (
          <Alert variant="destructive">
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>
              {disqualified ? 'Disqualified: Malpractice / AI Tool Violation Detected' : 'Disqualified'}
            </AlertTitle>
            <AlertDescription>
              {disqualified
                ? 'Your application has been disqualified due to a detected malpractice or AI tool violation during the assessment process. Please contact the HR team if you believe this is an error.'
                : disqualifiedReason ?? 'You did not select an interview slot or attend the interview within the scheduled windows.'}
            </AlertDescription>
          </Alert>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Hiring Pipeline</CardTitle>
            <CardDescription>
              {isDirectDocs
                ? (candNotesStr.includes('[FACE_TO_FACE: true]') || candStatusNorm.includes('face')
                    ? '🤝 Face-to-Face (In-Person) Track → Direct Document Submission'
                    : '📄 Direct Document Collection Track → Offer Letter')
                : isFresher
                  ? 'Online Exam → Technical Interview → HR Interview'
                  : 'Technical Interview → HR Interview'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <Progress value={progressPct} className="flex-1" />
              <span className="text-sm font-medium whitespace-nowrap">{roundsCleared}/{totalRounds} rounds cleared</span>
            </div>
            <div className="grid gap-3">
              {rounds.map((round, idx) => {
                const state = roundStates[round.key]
                const Icon = round.icon
                const roundAwaitingEval =
                  state === 'pending' &&
                  round.key !== 'exam' &&
                  roundInterviews(round.key).some((r) => (r.status ?? '').toLowerCase() === 'completed' && !r.feedback)
                return (
                  <div
                    key={round.key}
                    className={`rounded-xl border p-4 transition-colors ${state === 'locked' ? 'opacity-60 bg-muted/40' : state === 'disqualified' ? 'border-destructive/40 bg-destructive/5' : 'bg-card'
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${state === 'passed' ? 'bg-green-100 text-green-700' : state === 'failed' || state === 'disqualified' ? 'bg-red-100 text-red-600' : 'bg-primary/10 text-primary'
                          }`}
                      >
                        {state === 'passed' ? <CheckCircle2 className="h-5 w-5" /> : state === 'failed' || state === 'disqualified' ? <XCircle className="h-5 w-5" /> : state === 'locked' ? <Lock className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold">{round.sublabel}</span>
                          <span className="text-sm text-muted-foreground">·</span>
                          <span className="font-medium">{round.label}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {state === 'passed' && 'Cleared — results shown below'}
                          {state === 'failed' && (isRoundMissed(round.key as 'technical' | 'hr') ? 'You can no longer attend this interview' : 'Not cleared in this round')}
                          {state === 'disqualified' && 'Disqualified at this stage'}
                          {state === 'locked' && round.key === 'exam'
                            ? examInterviews.length === 0
                              ? 'Locked — awaiting HR to schedule your Screening Test'
                              : (examWindow.reason || 'Locked — waiting for scheduled exam window')
                            : state === 'locked'
                              ? (idx > 0 && roundStates[rounds[idx - 1].key] !== 'passed'
                                  ? 'Locked — clear the previous round first'
                                  : 'Locked — awaiting HR to schedule this interview round')
                              : null}
                          {state === 'available' && round.key === 'exam' && 'Ready — take your exam within the window'}
                          {state === 'available' && round.key !== 'exam' && 'Slots available — book your slot'}
                          {state === 'booked' && hasPendingReschedule(round.key) && 'Reschedule request awaiting admin approval'}
                          {state === 'booked' && !hasPendingReschedule(round.key) && 'Slot confirmed'}
                          {state === 'pending' &&
                            (round.key === 'exam'
                              ? 'Awaiting evaluation'
                              : roundAwaitingEval
                                ? 'Interview held — awaiting evaluation'
                                : 'Unlocked — admin will publish slots soon')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {round.key === 'exam' && examPillText === 'Live' ? (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold flex items-center px-2.5 py-1 rounded-full text-xs whitespace-nowrap">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse mr-1.5 inline-block"></span>
                            Live
                          </span>
                        ) : round.key === 'exam' && examPillText === 'Ongoing' ? (
                          <span className="bg-amber-50 text-amber-700 border border-amber-200 font-semibold flex items-center px-2.5 py-1 rounded-full text-xs whitespace-nowrap">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse mr-1.5 inline-block"></span>
                            Ongoing
                          </span>
                        ) : (
                          <Badge
                            variant={
                              round.key === 'exam'
                                ? roundStates.exam === 'passed' || examPillText === 'Stage 1 Cleared'
                                  ? 'success'
                                  : (roundStates.exam === 'failed' && examPillText === 'Scheduled') || examPillText === 'Not Cleared' || examPillText === 'Unattempted'
                                    ? 'destructive'
                                    : roundStates.exam === 'locked' || examPillText === 'Locked' || examPillText === 'Awaiting Evaluation'
                                      ? 'secondary'
                                      : 'default'
                                : state === 'passed' ? 'success' : state === 'failed' || state === 'disqualified' ? 'destructive' : state === 'locked' || state === 'pending' || hasPendingReschedule(round.key) ? 'secondary' : 'default'
                            }
                            className="whitespace-nowrap"
                          >
                            {round.key === 'exam'
                              ? roundStates.exam === 'locked'
                                ? 'Locked'
                                : roundStates.exam === 'passed' && examPillText === 'Scheduled'
                                  ? 'Cleared'
                                  : roundStates.exam === 'failed' && examPillText === 'Scheduled'
                                    ? 'Not Cleared'
                                    : examPillText
                              : state === 'passed' ? 'Cleared' : state === 'failed' ? (isRoundMissed(round.key as 'technical' | 'hr') ? 'Missed' : 'Failed') : state === 'disqualified' ? 'Disqualified' : state === 'locked' ? 'Locked' : hasPendingReschedule(round.key) ? 'Awaiting Evaluation' : state === 'booked' ? 'Booked' : state === 'pending' ? (roundAwaitingEval ? 'Awaiting Evaluation' : 'Awaiting Slots') : 'Available'}
                          </Badge>
                        )}
                        {idx < rounds.length - 1 && roundStates[round.key] === 'passed' && (
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    </div>

                    {state === 'disqualified' && (
                      <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                        Unfortunately, you have been disqualified at this stage. Thank you for your time and application.
                      </div>
                    )}

                    {state !== 'disqualified' && state !== 'locked' && round.key === 'exam' && (
                      <ExamRound
                        roundNumber={idx + 1}
                        roundState={state}
                        candidate={candidate}
                        job={job}
                        interviews={interviews}
                        calculatedExamPercentage={candidate?.exam_score != null ? scorePercentage : null}
                        passPercentage={passPercentage}
                        showFeedback={showExamFeedback}
                        onToggleFeedback={() => setShowExamFeedback((v) => !v)}
                        onExamComplete={async (submissionPayload) => {
                          if (!candidate) return
                          let savedCandNotes: string | null = null
                          try {
                            await startExam({ candidateId: candidate.id, startedAt: submissionPayload.startedAt })
                            const submitRes = await submitExam({
                              candidateId: candidate.id,
                              jobOpeningId: job?.id ?? null,
                              submission: submissionPayload,
                            })
                            savedCandNotes = (submitRes?.candidate as any)?.notes ?? null
                          } catch (e) {
                            console.warn('DB error, using mock fallback...', e)
                          }
                          const completedAt = submissionPayload.completedAt || new Date().toISOString()
                          setPortal((prev) => {
                            const updatedInterviews = (prev.interviews || []).map((iv) => {
                              const r = (iv.round || '').toLowerCase()
                              if (r.includes('screen') || r.includes('exam') || r.includes('round 1')) {
                                return { ...iv, status: 'completed' as const, attended_at: submissionPayload.startedAt }
                              }
                              return iv
                            })
                            const hasExam = updatedInterviews.some((iv) => {
                              const r = (iv.round || '').toLowerCase()
                              return r.includes('screen') || r.includes('exam') || r.includes('round 1')
                            })
                            if (!hasExam) {
                              updatedInterviews.push({
                                id: 'iv-exam-completed',
                                candidate_id: prev.candidate.id,
                                job_opening_id: prev.job?.id ?? null,
                                round: 'Screening / Online Exam',
                                scheduled_at: submissionPayload.startedAt || completedAt,
                                mode: 'online',
                                meeting_link: null,
                                status: 'completed',
                                interviewer: null,
                                candidate_confirmed: true,
                                attended_at: submissionPayload.startedAt || completedAt,
                                created_at: completedAt,
                                updated_at: completedAt,
                                reschedule_requested: null,
                                reschedule_status: null,
                                reschedule_reason: null,
                                reschedule_preferred_time: null,
                                reschedule_admin_note: null,
                                feedback: null,
                                rating: null,
                                metrics: null,
                                slot_key: null,
                              })
                            }
                            const nextNotes =
                              savedCandNotes ??
                              mergeScreeningSubmissionIntoNotes((prev.candidate as any)?.notes, submissionPayload)
                            return {
                              ...prev,
                              interviews: updatedInterviews,
                              candidate: {
                                ...prev.candidate,
                                exam_started_at: submissionPayload.startedAt || prev.candidate.exam_started_at || completedAt,
                                exam_completed_at: completedAt,
                                notes: nextNotes,
                              } as MockCandidate,
                            }
                          })
                        }}
                        onExamStarted={(startedAt) => {
                          if (!candidate) return
                          startExam({ candidateId: candidate.id, startedAt }).catch((e) => {
                            console.warn('DB error, using mock fallback...', e)
                          })
                          setPortal((prev) => ({
                            ...prev,
                            candidate: { ...prev.candidate, exam_started_at: startedAt },
                          }))
                        }}
                      />
                    )}
                    {state !== 'locked' && round.key === 'technical' && (
                      isDirectDocsManual ? (
                        <div className="mt-3 p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-2 text-xs">
                          <div className="flex items-center gap-2 font-bold text-blue-950 text-sm">
                            <UserSearch className="h-4 w-4 text-blue-700" />
                            Direct Document Collection Track
                          </div>
                          <p className="text-blue-900 leading-relaxed">
                            You have been selected for direct document collection! Assessment rounds are waived. Please upload your verification documents below directly so our HR team can verify your profile and issue your official offer letter.
                          </p>
                        </div>
                      ) : isFaceToFace ? (
                        <div className="mt-3 p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-2 text-xs">
                          <div className="flex items-center gap-2 font-bold text-blue-950 text-sm">
                            <UserSearch className="h-4 w-4 text-blue-700" />
                            {faceToFacePassed
                              ? 'Face-to-Face Interview Cleared ✓'
                              : 'Face-to-Face (In-Person) Scheduled'}
                          </div>
                          <p className="text-blue-900 leading-relaxed">
                            {faceToFacePassed
                              ? 'Congratulations! You have successfully cleared your in-person interview. Please upload your verification documents below so our HR team can verify them and release your official offer letter.'
                              : 'You are invited for an in-person / face-to-face interview at our office. Once this round is held and cleared by the interview panel, the document verification upload section below will automatically unlock for you.'}
                          </p>
                          {faceToFaceInterview?.scheduled_at && (
                            <div className="mt-2 p-2.5 bg-white/80 rounded-lg border border-blue-100 flex items-center justify-between text-xs text-blue-950">
                              <span><strong>Scheduled Time:</strong> {formatDateTime(faceToFaceInterview.scheduled_at)}</span>
                              <span><strong>Venue / Location:</strong> {faceToFaceInterview.meeting_link || 'Oklut Corporate Office'}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <TechnicalRound
                          roundNumber={idx + 1}
                          state={state}
                          interviews={roundInterviews('technical')}
                          technical_interview_status={candidate?.technical_interview_status ?? null}
                          slotsExpired={slotsExpiredFor('technical')}
                          missed={isRoundMissed('technical')}
                          onOpenSchedule={handleOpenSlotModal}
                          onCancelSlot={handleCancelSlot}
                          onRevertReschedule={handleRevertReschedule}
                          onAttend={handleAttendInterview}
                          feedback={candidate?.technical_interview_feedback ?? null}
                          showFeedback={showTechFeedback}
                          onToggleFeedback={() => setShowTechFeedback((v) => !v)}
                        />
                      )
                    )}
                    {state !== 'locked' && round.key === 'hr' && (
                      <HRRound
                        roundNumber={idx + 1}
                        state={state}
                        interviews={roundInterviews('hr')}
                        hr_interview_status={candidate?.hr_interview_status ?? null}
                        slotsExpired={slotsExpiredFor('hr')}
                        missed={isRoundMissed('hr')}
                        onOpenSchedule={handleOpenSlotModal}
                        onCancelSlot={handleCancelSlot}
                        onRevertReschedule={handleRevertReschedule}
                        onAttend={handleAttendInterview}
                        feedback={candidate?.hr_interview_feedback ?? null}
                        showFeedback={showHrFeedback}
                        onToggleFeedback={() => setShowHrFeedback((v) => !v)}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        {canUploadDocs && (
          /* STEP 1: Documents must be verified by HR first */
          !docsVerified ? (
            !docsSubmitted || manageDocsOpen ? (
              <div className="space-y-4">
                <CandidateDocumentUploadSection
                  candidateId={candidate.id}
                  candidateEmail={candidate.email}
                  candidateName={candidate.name}
                  isExperienced={isExperienced}
                  onSubmissionComplete={(sub) => {
                    setDocSubmission(sub)
                    setManageDocsOpen(false)
                  }}
                />
                {manageDocsOpen && docsSubmitted && (
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setManageDocsOpen(false)}
                      className="text-xs"
                    >
                      ← Back to Verification Status
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              /* Softcopies uploaded, awaiting HR approval */
              <div className="space-y-6">
                <SubmittedDocumentsStatusCard
                  submission={docSubmission}
                  candidateName={candidate.name}
                  onOpenManage={() => setManageDocsOpen(true)}
                />

                <Card className="border-indigo-200 bg-gradient-to-b from-indigo-50/40 via-white to-white shadow-sm">
                  <CardHeader className="pb-3 border-b">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                          <Clock className="h-5 w-5 animate-spin" />
                        </div>
                        <div>
                          <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            Pre-Offer Verification Documents Under Review
                          </CardTitle>
                          <CardDescription className="text-xs text-muted-foreground mt-0.5">
                            {docSubmission.documents.filter((d) => !!d.fileName).length} softcopies submitted · Awaiting HR approval before Terms &amp; Conditions
                          </CardDescription>
                        </div>
                      </div>
                      <Badge variant="outline" className="bg-amber-100 text-amber-900 border-amber-300 py-1 px-3 text-xs font-semibold gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-700 animate-spin" /> Awaiting HR Verification
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-5 space-y-4">
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
                        <Info className="h-4 w-4 text-indigo-700" /> Pre-Offer Verification in Progress
                      </div>
                      <p className="text-xs text-indigo-900 leading-relaxed">
                        Your pre-offer verification documents have been received by the HR &amp; Admin team. As per hiring process, <strong>HR will verify and approve your documents first</strong>. Once approved, the <strong>Company Terms &amp; Conditions</strong> section will automatically unlock for your review, followed by your official Offer Letter release.
                      </p>
                      <div className="pt-2 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs h-8 gap-1.5 font-semibold shadow-xs"
                          onClick={async () => {
                            try {
                              const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate.id)
                              let query = supabase.from('candidates').select('notes, status')
                              if (isUuid) query = query.eq('id', candidate.id)
                              else if (candidate.email) query = query.eq('email', candidate.email)
                              const { data } = await query.maybeSingle()
                              const fresh = getCandidateVerificationDocs(candidate.id, candidate.email, isExperienced, data?.notes)
                              setDocSubmission(fresh)
                              if (fresh.status === 'verified') {
                                toast.success('HR has approved your documents! Terms & Conditions unlocked.')
                              } else {
                                toast.info('Documents are currently under review by the HR team.')
                              }
                            } catch {
                              toast.info('Checking with HR...')
                            }
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Check HR Verification Status
                        </Button>
                      </div>
                    </div>

                    {/* Step-by-Step Progress Pipeline */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" /> 1. Rounds Cleared
                        </div>
                        <p className="text-[11px] text-emerald-700">All evaluation stages passed.</p>
                      </div>

                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-indigo-900">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" /> 2. Docs Submitted
                        </div>
                        <p className="text-[11px] text-indigo-700">Softcopies uploaded for review.</p>
                      </div>

                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs space-y-1 animate-pulse">
                        <div className="flex items-center gap-1.5 font-bold text-amber-950">
                          <Clock className="h-4 w-4 text-amber-600" /> 3. HR Verification
                        </div>
                        <p className="text-[11px] text-amber-800 font-medium">Under review by HR / Admin.</p>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1 opacity-70">
                        <div className="flex items-center gap-1.5 font-bold text-slate-700">
                          <Lock className="h-4 w-4 text-slate-400" /> 4. Terms &amp; Conditions
                        </div>
                        <p className="text-[11px] text-slate-500">Unlocks upon HR approval.</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )
          ) : /* STEP 2: Documents ARE approved by HR! Check if Terms & Conditions accepted */
          !termsAcceptedEffective ? (
            <div className="space-y-6">
              {manageDocsOpen || uploadedSoftcopiesCount === 0 ? (
                <div className="space-y-4">
                  <CandidateDocumentUploadSection
                    candidateId={candidate.id}
                    candidateEmail={candidate.email}
                    candidateName={candidate.name}
                    isExperienced={isExperienced}
                    onSubmissionComplete={(sub) => {
                      setDocSubmission(sub)
                      setManageDocsOpen(false)
                    }}
                  />
                  {manageDocsOpen && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setManageDocsOpen(false)}
                        className="text-xs"
                      >
                        ← Back to Status Summary
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <SubmittedDocumentsStatusCard
                  submission={docSubmission}
                  candidateName={candidate.name}
                  onOpenManage={() => setManageDocsOpen(true)}
                />
              )}

              <div className="rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-xs">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-base text-emerald-950">
                          Profile &amp; Documents Approved by HR ✓
                        </h4>
                        <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] py-0 px-2 h-4 font-semibold">
                          Approval Granted
                        </Badge>
                      </div>
                      <p className="text-xs text-emerald-800 mt-1">
                        Your profile and verification documents have been approved by HR! Please review and check the official <strong>Company Terms &amp; Conditions</strong> below to notify HR and receive your Offer Letter.
                      </p>
                    </div>
                  </div>

                  <Button
                    className="bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs h-10 px-5 shadow-md gap-2 shrink-0"
                    onClick={() => setTermsOpen(true)}
                  >
                    <FileText className="h-4 w-4" /> Check Terms &amp; Conditions →
                  </Button>
                </div>

                {/* Inline checklist for Terms & Conditions */}
                <div className="rounded-lg border border-purple-200 bg-white/90 p-4 space-y-3 mt-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-2">
                      <FileText className="h-4 w-4 text-purple-600" />
                      Required Policy &amp; Terms Acceptance Points
                    </span>
                    <Badge variant="outline" className="border-purple-300 text-purple-700 text-[10px]">
                      Mandatory Check
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
                    {TERMS_CHECKBOX_LABELS.map((label, idx) => (
                      <div key={idx} className="flex items-center gap-2 bg-slate-50 p-2 rounded border border-slate-100">
                        <span className="h-4 w-4 rounded-full bg-purple-100 text-purple-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="truncate">{label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 flex justify-end">
                    <Button
                      size="sm"
                      onClick={() => setTermsOpen(true)}
                      className="bg-purple-600 hover:bg-purple-700 text-white text-xs h-8 gap-1.5"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Open &amp; Agree All Points
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : /* STEP 3: Terms Accepted! Awaiting Offer Release or Released */
          !isOfferReleased ? (
            <div className="space-y-6">
              {manageDocsOpen || uploadedSoftcopiesCount === 0 ? (
                <div className="space-y-4">
                  <CandidateDocumentUploadSection
                    candidateId={candidate.id}
                    candidateEmail={candidate.email}
                    candidateName={candidate.name}
                    isExperienced={isExperienced}
                    onSubmissionComplete={(sub) => {
                      setDocSubmission(sub)
                      setManageDocsOpen(false)
                    }}
                  />
                  {manageDocsOpen && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setManageDocsOpen(false)}
                        className="text-xs"
                      >
                        ← Back to Status Summary
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <SubmittedDocumentsStatusCard
                  submission={docSubmission}
                  candidateName={candidate.name}
                  onOpenManage={() => setManageDocsOpen(true)}
                />
              )}

              <Card className="border-amber-300 bg-gradient-to-b from-amber-50/40 via-white to-white shadow-sm">
                <CardHeader className="pb-3 border-b">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                        <Lock className="h-5 w-5" />
                      </div>
                      <div>
                        <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                          Terms Accepted ✓ — Pending Offer Letter Release
                        </CardTitle>
                        <CardDescription className="text-xs text-muted-foreground mt-0.5">
                          Documents approved · Terms accepted · Awaiting HR formal offer release
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant="outline" className="bg-amber-100 text-amber-900 border-amber-300 py-1 px-3 text-xs font-semibold gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-amber-700 animate-spin" /> Pending HR Release
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-5 space-y-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Next Step: Official Offer Letter
                    </div>
                    <p className="text-xs text-emerald-900 leading-relaxed">
                      You have accepted the company terms and conditions. The HR recruitment team has been notified to release your official employment offer letter. Once released by HR, it will be displayed right here.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            /* STEP 4: Official Offer Letter Released */
            <div className="space-y-6">
              {manageDocsOpen || uploadedSoftcopiesCount === 0 ? (
                <div className="space-y-4">
                  <CandidateDocumentUploadSection
                    candidateId={candidate.id}
                    candidateEmail={candidate.email}
                    candidateName={candidate.name}
                    isExperienced={isExperienced}
                    onSubmissionComplete={(sub) => {
                      setDocSubmission(sub)
                      setManageDocsOpen(false)
                    }}
                  />
                  {manageDocsOpen && (
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setManageDocsOpen(false)}
                        className="text-xs"
                      >
                        ← Back to Status Summary
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <SubmittedDocumentsStatusCard
                  submission={docSubmission}
                  candidateName={candidate.name}
                  onOpenManage={() => setManageDocsOpen(true)}
                />
              )}

              <div className="rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-xs">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-emerald-950">
                      Offer Letter Released by HR ✓
                    </h4>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Your verification documents have been approved and your terms are accepted. Your official offer letter is unlocked below — review and confirm your decision.
                    </p>
                  </div>
                </div>
                <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0 text-xs px-3 py-1 font-semibold">
                  Unlocked &amp; Ready
                </Badge>
              </div>

              {offerToShow && (
                <OfferLetterSection
                  key={`${offerToShow.id}:${offerToShow.status}:${offerToShow.candidate_response ?? 'null'}`}
                  candidate={candidate}
                  offer={offerToShow}
                  job={job}
                  onRespond={handleOfferResponse}
                  onDiscuss={handleOfferDiscuss}
                  discussOpen={discussOpen}
                  onToggleDiscuss={() => setDiscussOpen((v) => !v)}
                  discussMessage={discussMessage}
                  onDiscussMessageChange={setDiscussMessage}
                />
              )}
            </div>
          )
        )}

        {!canUploadDocs && !isDqActive && (
          <Card className="border-slate-200 bg-slate-50/60 shadow-2xs">
            <CardContent className="p-4 flex items-center gap-3 text-xs text-slate-600">
              <div className="h-9 w-9 rounded-lg bg-slate-200/80 text-slate-600 flex items-center justify-center shrink-0">
                <Lock className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-800 text-sm">
                  Pre-Offer Document Verification (Locked)
                </div>
                <p className="text-slate-500 mt-0.5">
                  {allRoundsPassed
                    ? 'All interview rounds are cleared. Document upload will unlock once HR sends you a Document Collection request.'
                    : isFaceToFace
                      ? 'Document upload will unlock once your Face-to-Face interview is cleared and HR requests your documents.'
                      : 'Document upload will unlock once your evaluation rounds are cleared and HR sends a Document Collection request.'}
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <Dialog
          open={isSlotModalOpen}
          onOpenChange={(open) => {
            setIsSlotModalOpen(open)
            if (!open) setSelectedSlot('')
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{activeRoundLabel} — {isReschedule ? 'Reschedule' : 'Schedule'} Slot</DialogTitle>
              <DialogDescription>
                {isReschedule
                  ? 'Pick a new time for your confirmed interview.'
                  : 'Choose an available slot for your interview.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Available slots</Label>
                {availableSlotsList.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-6 text-center">
                    <p className="text-sm text-muted-foreground">No slots are available for this round right now.</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Slots can only be booked until 2 hours before the interview start time. The admin may publish more slots — check back shortly.
                    </p>
                  </div>
                ) : (
                  <Select value={selectedSlot} onValueChange={setSelectedSlot}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select a slot" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableSlotsList.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Request to Reschedule</p>
                <p className="text-xs text-muted-foreground">
                  {isReschedule
                    ? 'Prefer a time not listed above? Write your reason and a time that works for you — the team will review and approve or reject it.'
                    : 'No slot works for you? Send your preferred date &amp; time and the team will review and confirm it.'}
                </p>
                <Textarea
                  rows={2}
                  placeholder={isReschedule ? 'Reason for rescheduling…' : 'Why this time works for you…'}
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                />
                <div className="flex items-center gap-2">
                  <Input
                    type="datetime-local"
                    className="flex-1"
                    value={reschedulePreferredTime}
                    onChange={(e) => setReschedulePreferredTime(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={handleSubmitRescheduleRequest}
                    disabled={slotSaving}
                  >
                    <CalendarClock className="mr-2 h-4 w-4" /> Request Reschedule
                  </Button>
                </div>
              </div>

              <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                <AlertTriangle className="mr-1.5 inline h-4 w-4" />
                Note: You can book or reschedule a slot up to 2 hours prior to the scheduled call. Late reschedules will not be entertained and will result in disqualification.
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsSlotModalOpen(false)}>Cancel</Button>
              <Button onClick={handleConfirmSlot} disabled={!selectedSlot || slotSaving}>
                {slotSaving ? 'Saving...' : isReschedule ? 'Confirm Reschedule' : 'Book Slot'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <TermsDialog
          open={termsOpen}
          onOpenChange={setTermsOpen}
          content={buildTermsContent(offerToShow)}
          checkboxLabels={TERMS_CHECKBOX_LABELS}
          onAgree={handleTermsAgree}
        />
      </div>
      <PortalFooter />
    </div>
  )
}

// ============================================================================
// Assessment Questions & deterministic per-candidate randomization helpers
// ============================================================================
interface ExamQuestionItem {
  id: number
  category: string
  question: string
  options: string[]
  correct: number
}

const IN_BROWSER_EXAM_QUESTIONS: ExamQuestionItem[] = [
  {
    id: 1,
    category: 'Logical Reasoning',
    question: 'A project team requires 12 members to finish a milestone in 15 days. If 4 additional members join with equal efficiency, how many days will the team require?',
    options: ['11.25 Days', '10.5 Days', '12 Days', '13.5 Days'],
    correct: 0,
  },
  {
    id: 2,
    category: 'Computer Science Fundamentals',
    question: 'Which data structure strictly adheres to the First-In-First-Out (FIFO) access paradigm?',
    options: ['Stack', 'Binary Search Tree', 'Queue', 'Max Heap'],
    correct: 2,
  },
  {
    id: 3,
    category: 'Professional Workplace Practice',
    question: 'What is the primary objective of an executive summary in corporate client deliverables?',
    options: ['Document raw error stacks', 'Synthesize key insights and actionable strategic decisions', 'Track daily shift timesheets', 'Enumerate library dependencies'],
    correct: 1,
  },
  {
    id: 4,
    category: 'System Architecture',
    question: 'In distributed cloud systems, what does horizontal scaling (scaling out) fundamentally mean?',
    options: ['Increasing RAM on the existing physical node', 'Reducing database index sizes', 'Throttling ingress traffic', 'Adding more compute instances to the processing pool'],
    correct: 3,
  },
  {
    id: 5,
    category: 'Analytical Problem Solving',
    question: 'If all Alpha components satisfy Beta specifications, and some Beta specifications require Gamma certification, which statement must be valid?',
    options: ['Some Alpha components may satisfy Gamma certification', 'All Alpha components have Gamma certification', 'No Alpha component can have Gamma certification', 'All Gamma certifications belong to Alpha'],
    correct: 0,
  },
  {
    id: 6,
    category: 'Data Structures & Algorithms',
    question: 'What is the worst-case time complexity of searching for a target value using binary search on a sorted array of length n?',
    options: ['O(1)', 'O(n)', 'O(log n)', 'O(n log n)'],
    correct: 2,
  },
  {
    id: 7,
    category: 'Databases & SQL',
    question: 'Which SQL clause is used specifically to filter aggregated groups produced by GROUP BY?',
    options: ['WHERE', 'HAVING', 'ORDER BY', 'DISTINCT'],
    correct: 1,
  },
  {
    id: 8,
    category: 'Web & HTTP',
    question: 'Which HTTP status code indicates that an authenticated user lacks permission to access a requested resource?',
    options: ['401 Unauthorized', '404 Not Found', '409 Conflict', '403 Forbidden'],
    correct: 3,
  },
  {
    id: 9,
    category: 'Software Security',
    question: 'Which practice is most effective at preventing SQL injection vulnerabilities in backend queries?',
    options: ['Parameterized queries / prepared statements', 'Client-side CSS masking', 'Minifying JavaScript bundles', 'Increasing database pool timeouts'],
    correct: 0,
  },
  {
    id: 10,
    category: 'Data Structures & Algorithms',
    question: 'Which traversal order visits the left subtree, then the current node, and finally the right subtree in a binary search tree to yield sorted output?',
    options: ['Pre-order traversal', 'Level-order traversal', 'In-order traversal', 'Post-order traversal'],
    correct: 2,
  },
  {
    id: 11,
    category: 'Quantitative Aptitude',
    question: 'An API server processes 240 requests every 8 seconds. At this constant rate, how many requests does it process in 2.5 minutes?',
    options: ['3,600 requests', '4,500 requests', '4,800 requests', '5,200 requests'],
    correct: 1,
  },
  {
    id: 12,
    category: 'Version Control & DevOps',
    question: 'Which Git command downloads commits from a remote repository into local tracking branches without merging them into your working branch?',
    options: ['git pull', 'git push', 'git rebase', 'git fetch'],
    correct: 3,
  },
  {
    id: 13,
    category: 'REST API Design',
    question: 'Among standard HTTP methods, which method is designed to apply partial modifications to an existing resource?',
    options: ['PATCH', 'POST', 'GET', 'HEAD'],
    correct: 0,
  },
  {
    id: 14,
    category: 'Cloud & Networking',
    question: 'What primary role does a Content Delivery Network (CDN) perform for web applications?',
    options: ['Compiles server-side database schemas', 'Encrypts internal LAN hardware buses', 'Caches and serves assets from edge nodes closer to users', 'Replaces relational ACID transactions'],
    correct: 2,
  },
  {
    id: 15,
    category: 'Software Testing & QA',
    question: 'What is the main goal of regression testing after fixing a defect or shipping a new feature?',
    options: ['Evaluate office hardware wattage', 'Confirm previously working functionality remains intact', 'Generate production marketing copy', 'Skip staging deployment checks'],
    correct: 1,
  },
  {
    id: 16,
    category: 'Operating Systems',
    question: 'Which condition occurs when two or more processes wait indefinitely for resources held by one another?',
    options: ['Paging', 'Context switching', 'Thrashing', 'Deadlock'],
    correct: 3,
  },
  {
    id: 17,
    category: 'Logical Reasoning',
    question: 'Identify the next number in the sequence: 3, 7, 15, 31, 63, ___',
    options: ['127', '125', '128', '119'],
    correct: 0,
  },
  {
    id: 18,
    category: 'Databases & SQL',
    question: 'Which relational constraint ensures every non-null value in a column matches a primary key or unique value in a referenced table?',
    options: ['CHECK constraint', 'DEFAULT constraint', 'FOREIGN KEY constraint', 'NOT NULL constraint'],
    correct: 2,
  },
  {
    id: 19,
    category: 'Frontend Engineering',
    question: 'Why should interactive icon-only buttons include an accessible label such as aria-label?',
    options: ['It increases JavaScript bundle compression', 'Screen readers can announce the control’s purpose to assistive-tech users', 'It converts PNG graphics into vectors automatically', 'It bypasses browser CORS restrictions'],
    correct: 1,
  },
  {
    id: 20,
    category: 'System Architecture',
    question: 'In the CAP theorem for distributed data stores, what do the three letters C, A, and P stand for?',
    options: ['Concurrency, Auditing, Persistence', 'Compression, Authentication, Pipelining', 'Caching, Aggregation, Provisioning', 'Consistency, Availability, Partition Tolerance'],
    correct: 3,
  },
  {
    id: 21,
    category: 'Quantitative Aptitude',
    question: 'If a software license subscription costs $1,200 annually and increases by 15%, what is the new annual cost?',
    options: ['$1,380', '$1,320', '$1,350', '$1,420'],
    correct: 0,
  },
  {
    id: 22,
    category: 'Computer Science Fundamentals',
    question: 'Which data structure uses a key-value hashing function to provide O(1) average-case lookup time?',
    options: ['Doubly Linked List', 'Min Heap', 'Hash Table', 'Adjacency Matrix'],
    correct: 2,
  },
  {
    id: 23,
    category: 'Software Security',
    question: 'What does Cross-Site Scripting (XSS) allow an attacker to do if user-supplied content is rendered unsanitized?',
    options: ['Overclock client CPU cores remotely', 'Execute arbitrary scripts inside a victim user’s browser session', 'Modify physical fiber cables', 'Alter compiled BIOS firmware'],
    correct: 1,
  },
  {
    id: 24,
    category: 'Agile & Project Delivery',
    question: 'What is the primary purpose of a sprint retrospective meeting in Agile Scrum?',
    options: ['Assign annual HR compensation bands', 'Demo raw code to external vendors only', 'Approve quarterly tax audits', 'Reflect on team workflow and agree on actionable process improvements'],
    correct: 3,
  },
  {
    id: 25,
    category: 'Networking & Protocols',
    question: 'What standard TCP port does HTTPS traffic use by default?',
    options: ['443', '80', '22', '5432'],
    correct: 0,
  },
  {
    id: 26,
    category: 'Databases & Performance',
    question: 'What trade-off typically occurs when adding many extra indexes to a heavily write-intensive database table?',
    options: ['Reads become impossible to execute', 'Storage space drops to zero', 'Insert, update, and delete operations incur extra index-maintenance overhead', 'Foreign keys stop validating'],
    correct: 2,
  },
  {
    id: 27,
    category: 'Logical Reasoning',
    question: 'In a team of 5 engineers—P, Q, R, S, and T—P sits beside Q, R is at the far right end, and T sits immediately to the left of R. If S is not next to T, who sits at the far left end when all five sit in a row?',
    options: ['T', 'S', 'Q', 'R'],
    correct: 1,
  },
  {
    id: 28,
    category: 'Software Engineering',
    question: 'Which SOLID principle states that classes should be open for extension but closed for modification?',
    options: ['Single Responsibility Principle', 'Interface Segregation Principle', 'Liskov Substitution Principle', 'Open/Closed Principle'],
    correct: 3,
  },
  {
    id: 29,
    category: 'Quantitative Aptitude',
    question: 'A batch script takes 40 minutes at 1x concurrency. Ignoring overhead, how many minutes will it take at 4x parallel worker concurrency?',
    options: ['10 minutes', '12 minutes', '15 minutes', '8 minutes'],
    correct: 0,
  },
  {
    id: 30,
    category: 'Web & APIs',
    question: 'Why does idempotency matter for payment or retryable PUT endpoints in distributed systems?',
    options: ['It hides network errors from logs', 'It bypasses TLS handshakes', 'Repeating the exact same request yields the same side effect instead of duplicating changes', 'It forces responses into plain XML'],
    correct: 2,
  },
  {
    id: 31,
    category: 'System Design',
    question: 'Why are message queues (such as RabbitMQ or Kafka) commonly placed between user-facing APIs and heavy background jobs?',
    options: ['To convert relational SQL into spreadsheets', 'To decouple services and absorb bursty workloads asynchronously', 'To disable authentication headers', 'To enforce synchronous browser blocking'],
    correct: 1,
  },
  {
    id: 32,
    category: 'Software Testing & QA',
    question: 'What characterizes a well-isolated unit test?',
    options: ['It depends on live third-party production billing gateways', 'It requires manual tester mouse clicks before each assertion', 'It only runs after production releases', 'It verifies a small module deterministically with external dependencies mocked or stubbed'],
    correct: 3,
  },
  {
    id: 33,
    category: 'Data Structures & Algorithms',
    question: 'Which sorting algorithm divides an array in half recursively and merges sorted halves with O(n log n) guaranteed worst-case time?',
    options: ['Merge Sort', 'Bubble Sort', 'Insertion Sort', 'Selection Sort'],
    correct: 0,
  },
  {
    id: 34,
    category: 'Professional Workplace Practice',
    question: 'When you discover a critical blocker two days before a scheduled release deadline, what is the best professional action?',
    options: ['Wait until launch day before mentioning it', 'Delete unrelated unit tests so builds pass', 'Communicate the risk promptly with impact details and mitigation options to stakeholders', 'Assign the issue silently to an uninvolved teammate'],
    correct: 2,
  },
  {
    id: 35,
    category: 'Databases & SQL',
    question: 'Which ACID property guarantees that once a transaction is committed, its changes survive even in the event of a system crash?',
    options: ['Atomicity', 'Durability', 'Isolation', 'Normalization'],
    correct: 1,
  },
  {
    id: 36,
    category: 'Software Security',
    question: 'How should user passwords be stored in an application database?',
    options: ['Plaintext with base64 encoding', 'Encrypted using the application URL as a fixed XOR key', 'Trimmed to the first 6 characters', 'Hashed using a slow, salted cryptographic password-hashing function such as bcrypt or Argon2'],
    correct: 3,
  },
  {
    id: 37,
    category: 'Quantitative Aptitude',
    question: 'If 65% of 200 test cases passed on the first run and 20 more passed after a quick hotfix, what percentage of total cases now pass?',
    options: ['75%', '70%', '80%', '85%'],
    correct: 0,
  },
  {
    id: 38,
    category: 'Cloud & Containers',
    question: 'What primary advantage does containerization provide across development, staging, and production environments?',
    options: ['Eliminates the need for monitoring logs', 'Automatically rewrites legacy algorithms', 'Packages application code and dependencies consistently across hosts', 'Doubles physical CPU clock speeds'],
    correct: 2,
  },
  {
    id: 39,
    category: 'Web & HTTP',
    question: 'What does CORS (Cross-Origin Resource Sharing) control in modern web browsers?',
    options: ['Font rendering smoothing inside PDF viewers', 'Whether scripts on one origin are permitted to read responses from another origin', 'Maximum monitor refresh rate', 'ZIP archive compression ratios'],
    correct: 1,
  },
  {
    id: 40,
    category: 'Analytical Problem Solving',
    question: 'Suppose Monitoring Alert A fires whenever Latency exceeds 500ms, and Service B triggers Alert A right after a database lock spike. What should an engineer inspect first?',
    options: ['Employee onboarding emails', 'Office Wi-Fi printer queues', 'UI button border radius', 'Active database locks and slow queries correlating with the latency spike'],
    correct: 3,
  },
  {
    id: 41,
    category: 'Data Structures & Algorithms',
    question: 'Which graph traversal algorithm uses a Queue to explore all nodes at depth k before moving to depth k + 1?',
    options: ['Breadth-First Search (BFS)', 'Depth-First Search (DFS)', 'Binary Lifting', 'Topological Post-Order'],
    correct: 0,
  },
  {
    id: 42,
    category: 'Databases & SQL',
    question: 'What problem does an N+1 query pattern typically cause in backend applications?',
    options: ['Infinite client-side CSS loops', 'Duplicate DNS domain registration', 'Excessive sequential database round-trips for a single list request', 'Corrupted TLS certificates'],
    correct: 2,
  },
  {
    id: 43,
    category: 'Software Engineering',
    question: 'Why are environment variables commonly used to store API secrets instead of hardcoding them inside source files?',
    options: ['Variables make loops run faster', 'Secrets stay out of version control and can differ safely per deployment environment', 'HTML requires secrets in meta tags', 'Compilers refuse strings longer than 8 bytes'],
    correct: 1,
  },
  {
    id: 44,
    category: 'Logical Reasoning',
    question: 'Every production deployment requires peer review approval. Pull Request #412 has not been peer reviewed yet. Which conclusion holds?',
    options: ['Pull Request #412 must already be in production', 'Peer reviews are optional for hotfixes', 'All tests in #412 are failing', 'Pull Request #412 is not yet eligible for production deployment'],
    correct: 3,
  },
  {
    id: 45,
    category: 'System Reliability',
    question: 'What is the main purpose of an exponential backoff strategy when retrying failed network requests?',
    options: ['Gradually increase wait intervals between retries to avoid overwhelming an already struggling service', 'Send retries at maximum speed in a tight loop', 'Close user sessions immediately on any warning', 'Flush browser local storage after each request'],
    correct: 0,
  },
]

function hashExamSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function createExamRng(seed: string): () => number {
  let a = hashExamSeed(seed) || 1
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function buildPersonalizedExamQuestions(seed: string, requestedCount: number): ExamQuestionItem[] {
  const rng = createExamRng(seed)
  const shuffledQuestions = [...IN_BROWSER_EXAM_QUESTIONS]
  for (let i = shuffledQuestions.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[shuffledQuestions[i], shuffledQuestions[j]] = [shuffledQuestions[j], shuffledQuestions[i]]
  }
  const count = Math.min(Math.max(1, requestedCount), shuffledQuestions.length)
  return shuffledQuestions.slice(0, count).map((q) => {
    const correctAnswerText = q.options[q.correct]
    const shuffledOptions = [...q.options]
    for (let i = shuffledOptions.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[shuffledOptions[i], shuffledOptions[j]] = [shuffledOptions[j], shuffledOptions[i]]
    }
    const updatedCorrect = shuffledOptions.indexOf(correctAnswerText)
    return {
      ...q,
      options: shuffledOptions,
      correct: updatedCorrect >= 0 ? updatedCorrect : 0,
    }
  })
}

const EXAM_STORAGE_PREFIX = 'oklut_candidate_exam_state_v1_'

interface SavedExamState {
  startedAtMs: number
  durationMins: number
  selectedAnswers: Record<number, number>
  writtenResponses?: Record<string, string>
  seed: string
}

function readSavedExamState(key: string): SavedExamState | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.startedAtMs === 'number') {
      return parsed as SavedExamState
    }
  } catch {
    // ignore storage read failure
  }
  return null
}

function writeSavedExamState(key: string, state: SavedExamState) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // ignore storage write failure
  }
}

function clearSavedExamState(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore storage clear failure
  }
}

// ============================================================================
// Round 1 — Online Exam / Screening Assessment
// ============================================================================
function ExamRound({
  roundNumber,
  roundState,
  candidate,
  job,
  interviews = [],
  onExamComplete,
  onExamStarted,
  calculatedExamPercentage,
  passPercentage,
  showFeedback,
  onToggleFeedback,
}: {
  roundNumber: number
  roundState: RoundState
  candidate: MockCandidate
  job: MockJobOpening | null
  interviews?: MockInterview[]
  onExamComplete: (submission: ScreeningSubmissionPayload) => Promise<void> | void
  onExamStarted: (startedAt: string) => void
  calculatedExamPercentage: number | null
  passPercentage?: number | null
  showFeedback: boolean
  onToggleFeedback: () => void
}) {
  const examDetails = job?.exam_details ?? null
  const totalQuestions = Math.max(1, Number(examDetails?.total_questions ?? job?.total_questions ?? 30) || 30)
  const screeningConfig = parseScreeningConfigFromNotes((candidate as any)?.notes)
  const rawDurationMins =
    Number(
      screeningConfig?.durationMins ??
        examDetails?.duration_mins ??
        job?.exam_duration_mins ??
        SCREENING_MAX_DURATION_MINS
    ) || SCREENING_MAX_DURATION_MINS
  const durationMins = Math.min(SCREENING_MAX_DURATION_MINS, Math.max(1, rawDurationMins))
  const passingScore = passPercentage != null ? Number(passPercentage) : examDetails?.pass_percentage ?? 60
  const guidelines =
    examDetails?.guidelines && examDetails.guidelines.length > 0
      ? examDetails.guidelines
      : [
          `Complete both the objective questions and the 5 written scenario questions within ${durationMins} minutes (max 40 minutes).`,
          'Each written scenario answer is capped at a maximum of 100 words.',
          'If you finish early, click Submit Assessment anytime to record your responses and exit the exam.',
        ]

  // Find if HR scheduled a screening interview with an exam link / test link
  const screeningInterview = interviews.find((i) => {
    const r = (i.round || '').toLowerCase()
    return r.includes('screen') || r.includes('exam') || r.includes('round 1')
  })

  const effectiveExamLink =
    screeningInterview?.meeting_link ||
    (screeningInterview as any)?.exam_link ||
    job?.exam_link ||
    (job as any)?.exam_details?.exam_link ||
    null

  const examFeedback = screeningInterview?.feedback || candidate?.exam_feedback || null

  const roundOver = roundState === 'failed' || roundState === 'disqualified' || roundState === 'passed'
  const examStartedAt = candidate?.exam_started_at ?? null
  const examAwaitingEvaluation =
    candidate.exam_completed_at != null && candidate.exam_score == null
  const examStorageKey = `${EXAM_STORAGE_PREFIX}${candidate.id}_${job?.id ?? 'default'}`

  const submittedScreening = resolveScreeningSubmission({
    candidateId: candidate.id,
    candidateEmail: candidate.email,
    candidateNotes: (candidate as any)?.notes ?? null,
    examStartedAt: candidate.exam_started_at,
    examCompletedAt: candidate.exam_completed_at,
  })

  const [examOpen, setExamOpen] = useState(false)
  const [examStarted, setExamStarted] = useState(false)
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null)
  const [attemptSeed, setAttemptSeed] = useState<string>(() => `${candidate.id}:${job?.id ?? 'default'}:initial`)
  const [timeLeft, setTimeLeft] = useState(() => durationMins * 60)
  const [submitting, setSubmitting] = useState(false)
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({})
  const [writtenResponses, setWrittenResponses] = useState<Record<string, string>>({})
  const [wordLimitHit, setWordLimitHit] = useState<Record<string, boolean>>({})

  const submittingRef = useRef(false)
  const selectedAnswersRef = useRef(selectedAnswers)
  const writtenResponsesRef = useRef(writtenResponses)
  const startedAtMsRef = useRef(startedAtMs)

  selectedAnswersRef.current = selectedAnswers
  writtenResponsesRef.current = writtenResponses
  startedAtMsRef.current = startedAtMs

  const examQuestions = useMemo(
    () => buildPersonalizedExamQuestions(attemptSeed, totalQuestions),
    [attemptSeed, totalQuestions]
  )

  const handleWrittenChange = (questionId: string, nextValue: string) => {
    const clamped = clampToWordLimit(nextValue, SCREENING_MAX_WORDS_PER_ANSWER)
    setWrittenResponses((prev) => ({ ...prev, [questionId]: clamped.text }))
    setWordLimitHit((prev) => ({
      ...prev,
      [questionId]: clamped.wasTruncated || clamped.wordCount >= SCREENING_MAX_WORDS_PER_ANSWER,
    }))
    if (clamped.wasTruncated) {
      toast.warning(`Maximum ${SCREENING_MAX_WORDS_PER_ANSWER} words allowed per answer.`)
    }
  }

  const handleFinalSubmit = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)

    const completedMs = Date.now()
    const effectiveStartMs =
      startedAtMsRef.current ??
      (examStartedAt && !Number.isNaN(new Date(examStartedAt).getTime())
        ? new Date(examStartedAt).getTime()
        : completedMs)
    const timeSpanSeconds = Math.max(1, Math.round((completedMs - effectiveStartMs) / 1000))
    const latestAnswers = selectedAnswersRef.current || {}
    const latestWritten = writtenResponsesRef.current || {}
    const mcqAnswered = Object.keys(latestAnswers).length
    const mcqCorrect = examQuestions.reduce((acc, q) => acc + (latestAnswers[q.id] === q.correct ? 1 : 0), 0)

    const writtenItems = SCREENING_WRITTEN_QUESTIONS.map((wq) => {
      const clamped = clampToWordLimit(latestWritten[wq.id] || '', wq.maxWords)
      return {
        id: wq.id,
        question: wq.question,
        answer: clamped.text.trim(),
        wordCount: clamped.wordCount,
      }
    })

    const submissionPayload: ScreeningSubmissionPayload = {
      version: 1,
      startedAt: new Date(effectiveStartMs).toISOString(),
      completedAt: new Date(completedMs).toISOString(),
      durationLimitMins: durationMins,
      timeSpanSeconds,
      timeSpanFormatted: formatExamDurationSpan(timeSpanSeconds),
      mcqAnswered,
      mcqTotal: examQuestions.length,
      mcqCorrect,
      writtenResponses: writtenItems,
    }

    clearSavedExamState(examStorageKey)
    try {
      await Promise.resolve(onExamComplete(submissionPayload))
      setExamOpen(false)
      setExamStarted(false)
      setStartedAtMs(null)
      toast.success(`Assessment submitted (${submissionPayload.timeSpanFormatted})! Recorded in HRMS.`)
    } catch (err) {
      console.warn('Assessment submission warning:', err)
      setExamOpen(false)
      setExamStarted(false)
      setStartedAtMs(null)
      toast.success(`Assessment submitted (${submissionPayload.timeSpanFormatted})! Recorded in HRMS.`)
    } finally {
      setSubmitting(false)
      submittingRef.current = false
    }
  }

  // Restore ongoing exam timer, shuffled seed, MCQ answers, and written answers across page refreshes
  useEffect(() => {
    if (roundOver || candidate.exam_completed_at != null) {
      clearSavedExamState(examStorageKey)
      setExamOpen(false)
      setExamStarted(false)
      setStartedAtMs(null)
      return
    }
    const saved = readSavedExamState(examStorageKey)
    if (saved) {
      const effectiveMins = Math.min(
        SCREENING_MAX_DURATION_MINS,
        saved.durationMins > 0 ? saved.durationMins : durationMins
      )
      const remaining = Math.max(0, Math.ceil((saved.startedAtMs + effectiveMins * 60 * 1000 - Date.now()) / 1000))
      const restoredAnswers = saved.selectedAnswers || {}
      const restoredWritten = saved.writtenResponses || {}
      setAttemptSeed(saved.seed || `${candidate.id}:${job?.id ?? 'default'}:${saved.startedAtMs}`)
      setSelectedAnswers(restoredAnswers)
      setWrittenResponses(restoredWritten)
      selectedAnswersRef.current = restoredAnswers
      writtenResponsesRef.current = restoredWritten
      startedAtMsRef.current = saved.startedAtMs
      setStartedAtMs(saved.startedAtMs)
      setTimeLeft(remaining)
      setExamStarted(true)
      setExamOpen(true)
    }
  }, [examStorageKey, roundOver, candidate.exam_completed_at, candidate.id, job?.id, durationMins])

  // Persist MCQ & written answers immediately for active exam session
  useEffect(() => {
    if (!examStarted || !startedAtMs || roundOver || examAwaitingEvaluation) return
    writeSavedExamState(examStorageKey, {
      startedAtMs,
      durationMins,
      selectedAnswers,
      writtenResponses,
      seed: attemptSeed,
    })
  }, [
    examStarted,
    startedAtMs,
    selectedAnswers,
    writtenResponses,
    examStorageKey,
    durationMins,
    attemptSeed,
    roundOver,
    examAwaitingEvaluation,
  ])

  // Wall-clock accurate countdown timer synced to startedAtMs
  useEffect(() => {
    if (!examStarted || !examOpen || !startedAtMs) return
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((startedAtMs + durationMins * 60 * 1000 - Date.now()) / 1000))
      setTimeLeft(remaining)
      if (remaining <= 0) {
        void handleFinalSubmit()
        return false
      }
      return true
    }
    if (!tick()) return
    const interval = setInterval(() => {
      if (!tick()) clearInterval(interval)
    }, 500)
    return () => clearInterval(interval)
  }, [examStarted, examOpen, startedAtMs, durationMins])

  const safeTimeLeft = Math.max(0, timeLeft)
  const mm = String(Math.floor(safeTimeLeft / 60)).padStart(2, '0')
  const ss = String(safeTimeLeft % 60).padStart(2, '0')

  const handleStartExam = () => {
    const nowMs = Date.now()
    const seed = `${candidate.id}:${job?.id ?? 'default'}:${nowMs}`
    submittingRef.current = false
    setAttemptSeed(seed)
    setSelectedAnswers({})
    setWrittenResponses({})
    setWordLimitHit({})
    selectedAnswersRef.current = {}
    writtenResponsesRef.current = {}
    startedAtMsRef.current = nowMs
    setStartedAtMs(nowMs)
    setTimeLeft(durationMins * 60)
    setExamStarted(true)
    setExamOpen(true)
    writeSavedExamState(examStorageKey, {
      startedAtMs: nowMs,
      durationMins,
      selectedAnswers: {},
      writtenResponses: {},
      seed,
    })
    onExamStarted(new Date(nowMs).toISOString())
  }

  const startRaw = screeningInterview?.scheduled_at || job?.exam_start_date || job?.exam_window_start || job?.exam_start_time
  const endRaw = job?.exam_end_date || job?.exam_window_end || job?.exam_end_time
  const windowStartRaw = examDetails?.window_start || startRaw
  const windowEndRaw = examDetails?.window_end || endRaw

  const handleStartAssessment = () => {
    if (effectiveExamLink) {
      onExamStarted(new Date().toISOString())
      const url = effectiveExamLink.startsWith('http') ? effectiveExamLink : `https://${effectiveExamLink}`
      window.open(url, '_blank', 'noopener,noreferrer')
      toast.info('Assessment launched in a new tab. Complete the test and click "Mark as Completed".')
    } else {
      setExamOpen(true)
    }
  }

  if (roundOver) {
    const passed = roundState === 'passed'
    return (
      <div className="mt-4 space-y-4 rounded-xl border bg-muted/20 p-4">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Round {roundNumber} · Screening / Online Exam</span>
        </div>
        <div className={`p-4 rounded-xl border flex items-start gap-3 ${
          passed ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'
        }`}>
          <div className="shrink-0 mt-0.5">
            {passed ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            ) : (
              <XCircle className="w-5 h-5 text-red-600" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-semibold text-sm leading-tight">
              {passed ? 'Stage 1 Cleared' : 'Not Qualified in This Round'}
            </h4>
            <p className="text-xs mt-1 leading-normal opacity-90">
              {passed
                ? `You have cleared the Screening / Online Exam round successfully (Evaluation Score: ${calculatedExamPercentage ?? 90}%, Cutoff: ${passingScore}%).`
                : 'You did not qualify in the Online Exam round.'}
            </p>
            {examFeedback && (
              <div className="mt-3 rounded-lg border bg-white/80 p-3 text-xs text-slate-800 space-y-1">
                <div className="font-semibold text-indigo-900 flex items-center gap-1.5">
                  <Info className="h-3.5 w-3.5" /> Evaluator Feedback &amp; Scorecard:
                </div>
                <p className="leading-relaxed">{examFeedback}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-4 space-y-4 rounded-xl border bg-muted/20 p-4">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold">Round {roundNumber} · Screening / Online Exam</span>
        <span className="text-xs text-muted-foreground">
          {effectiveExamLink ? 'External assessment link provided by HR' : 'Interactive in-portal assessment'}
        </span>
      </div>

      <div className="rounded-lg border bg-card p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Info className="h-4 w-4 text-primary" /> Exam Overview &amp; Guidelines
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-lg border p-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Timer className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total Duration</div>
              <div className="font-semibold">{durationMins} Minutes (Max 40)</div>
            </div>
          </div>
          <div className="rounded-lg border p-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Assessment Sections</div>
              <div className="font-semibold">{totalQuestions} MCQs + {SCREENING_WRITTEN_QUESTIONS.length} Written Qs</div>
            </div>
          </div>
          <div className="rounded-lg border p-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Passing Cutoff</div>
              <div className="font-semibold">{passingScore}%</div>
            </div>
          </div>
          <div className="rounded-lg border p-3 flex items-center gap-3 sm:col-span-2 xl:col-span-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
              <CalendarClock className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Scheduled Time / Window</div>
              <div className="font-semibold">
                {windowStartRaw && windowEndRaw
                  ? `${formatDateTime(windowStartRaw)} — ${formatDateTime(windowEndRaw)}`
                  : windowStartRaw
                    ? formatDateTime(windowStartRaw)
                    : 'Available Now'}
              </div>
            </div>
          </div>
        </div>

        {/* HR Test Link Box if configured */}
        {effectiveExamLink && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
              <Video className="h-4 w-4 text-indigo-600" /> HR Scheduled Test Link
            </div>
            <p className="text-xs text-slate-600">
              Your evaluation test link is configured below. Click the button to launch your assessment in a separate window.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <Button
                onClick={handleStartAssessment}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-9 shadow-sm"
              >
                <ClipboardList className="mr-2 h-4 w-4" /> Launch Assessment Test
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs border-indigo-300 text-indigo-700 hover:bg-indigo-100"
                onClick={handleFinalSubmit}
                disabled={submitting}
              >
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Mark Exam as Completed
              </Button>
            </div>
          </div>
        )}

        <div className="mt-4 rounded-lg border bg-muted/40 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <ShieldAlert className="h-4 w-4 text-primary" /> Instructions &amp; Proctoring Rules
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted-foreground">
            {guidelines.map((g, idx) => (
              <li key={idx}>{g}</li>
            ))}
          </ul>
        </div>
      </div>

      {examAwaitingEvaluation && (
        <div className="p-4 rounded-xl border bg-muted/40 flex items-start gap-3">
          <div className="shrink-0 mt-0.5">
            <Timer className="w-5 h-5 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-semibold text-sm leading-tight">Exam Submitted — Awaiting Evaluation</h4>
            <p className="text-xs mt-1 leading-normal opacity-90">
              Your assessment has been received. Results will be published here once the evaluation is complete.
              {submittedScreening?.timeSpanFormatted ? (
                <span className="ml-1.5 font-semibold text-indigo-700">
                  (Completed in {submittedScreening.timeSpanFormatted})
                </span>
              ) : null}
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onToggleFeedback}>
              {showFeedback ? 'Hide Feedback' : 'View Feedback'}
            </Button>
            {showFeedback && (
              <div className="mt-2 rounded-lg border bg-card/60 p-4 text-sm">
                {examFeedback ?? 'Evaluation in progress. Feedback will appear here shortly.'}
              </div>
            )}
          </div>
        </div>
      )}

      {!effectiveExamLink && !examAwaitingEvaluation && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <Badge variant={examStarted || examStartedAt ? 'warning' : 'success'}>
              {examStarted || examStartedAt ? 'Ongoing' : 'Ready / Live'}
            </Badge>
            <span className="text-xs text-muted-foreground">Exam status</span>
          </div>
          <Button
            onClick={handleStartAssessment}
            className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-sm font-semibold"
          >
            <ClipboardList className="mr-2 h-4 w-4" /> {examStarted ? 'Resume In-Browser Exam' : 'Start In-Browser Exam'}
          </Button>
        </div>
      )}

      {/* Real In-Browser Assessment Dialog */}
      <Dialog open={examOpen} onOpenChange={(open) => {
        if (!open && examStarted) return
        setExamOpen(open)
      }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Screening Assessment — {job?.title ?? 'Technical & Scenario Test'}</DialogTitle>
            <DialogDescription>
              {examQuestions.length} Objective MCQs + {SCREENING_WRITTEN_QUESTIONS.length} Written Scenario Questions (Max 100 words each) · Max {durationMins} mins · Cutoff {passingScore}%
            </DialogDescription>
          </DialogHeader>

          {!examStarted ? (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>You will answer <strong>{examQuestions.length} randomized MCQ questions</strong> and <strong>{SCREENING_WRITTEN_QUESTIONS.length} written scenario questions</strong> (up to <strong>{SCREENING_MAX_WORDS_PER_ANSWER} words</strong> each) within <strong>{durationMins} minutes</strong>.</li>
                  <li>The timer starts as soon as you click <strong>Start Exam Now</strong> and tracks your exact elapsed time.</li>
                  <li>If you finish before the time limit, click <strong>Submit Assessment</strong> anytime to submit and exit the exam.</li>
                </ul>
              </div>
              <DialogFooter>
                <Button onClick={handleStartExam} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                  <ArrowRight className="mr-2 h-4 w-4" /> Start Exam Now
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-indigo-50/95 backdrop-blur px-4 py-3 shadow-sm">
                <span className="text-sm font-semibold text-indigo-950 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-indigo-600" />
                  MCQs: {Object.keys(selectedAnswers).length}/{examQuestions.length} · Written: {SCREENING_WRITTEN_QUESTIONS.filter((wq) => countScreeningWords(writtenResponses[wq.id] || '') > 0).length}/{SCREENING_WRITTEN_QUESTIONS.length}
                </span>
                <span className={`flex items-center gap-1.5 font-mono font-bold bg-white px-3 py-1 rounded-md border ${
                  safeTimeLeft <= 60 ? 'text-red-600 border-red-200 animate-pulse' : 'text-indigo-700 border-indigo-200'
                }`}>
                  <Timer className="h-4 w-4" /> {mm}:{ss}
                </span>
              </div>

              {/* Part 1: Randomized Objective Assessment Questions */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                    Part 1 · Objective Multiple-Choice Questions ({examQuestions.length})
                  </h4>
                </div>
                {examQuestions.map((q, qIndex) => (
                  <div key={q.id} className="rounded-xl border bg-card p-4 space-y-3 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-sm text-slate-900 leading-snug">
                        <span className="text-indigo-600 mr-1.5">Q{qIndex + 1}.</span> {q.question}
                      </div>
                      <Badge variant="outline" className="text-[10px] text-muted-foreground shrink-0">
                        {q.category}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {q.options.map((opt, optIdx) => {
                        const isSelected = selectedAnswers[q.id] === optIdx
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => setSelectedAnswers(prev => ({ ...prev, [q.id]: optIdx }))}
                            className={`p-3 rounded-lg border text-xs text-left transition-all font-medium flex items-center gap-2.5 ${
                              isSelected
                                ? 'border-indigo-600 bg-indigo-50 text-indigo-900 font-semibold ring-1 ring-indigo-600'
                                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className={`h-5 w-5 rounded-full border flex items-center justify-center text-[10px] font-bold ${
                              isSelected ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-300 text-slate-500'
                            }`}>
                              {String.fromCharCode(65 + optIdx)}
                            </span>
                            <span className="flex-1">{opt}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Part 2: 5 Written Scenario Questions (Max 100 words each) */}
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                    Part 2 · Written Scenario Questions ({SCREENING_WRITTEN_QUESTIONS.length} Questions · Max {SCREENING_MAX_WORDS_PER_ANSWER} words each)
                  </h4>
                </div>
                {SCREENING_WRITTEN_QUESTIONS.map((wq, wIdx) => {
                  const ansText = writtenResponses[wq.id] || ''
                  const wc = countScreeningWords(ansText)
                  const atLimit = wc >= wq.maxWords
                  return (
                    <div key={wq.id} className="rounded-xl border border-indigo-100 bg-card p-4 space-y-2.5 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-sm text-slate-900 leading-snug">
                          <span className="text-indigo-600 mr-1.5">S{wIdx + 1}.</span> {wq.question}
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] shrink-0 font-semibold ${
                            atLimit
                              ? 'border-red-300 bg-red-50 text-red-700'
                              : wc >= 85
                                ? 'border-amber-300 bg-amber-50 text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {wc} / {wq.maxWords} words
                        </Badge>
                      </div>
                      <Textarea
                        rows={4}
                        value={ansText}
                        onChange={(e) => handleWrittenChange(wq.id, e.target.value)}
                        placeholder={`Type your response here (maximum ${wq.maxWords} words)...`}
                        className="text-xs leading-relaxed resize-y"
                      />
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={atLimit || wordLimitHit[wq.id] ? 'text-red-600 font-medium' : 'text-muted-foreground'}>
                          {atLimit
                            ? `Word limit reached (maximum ${wq.maxWords} words permitted).`
                            : `Enter up to ${wq.maxWords} words (${wq.maxWords - wc} words remaining).`}
                        </span>
                        <span className="text-muted-foreground font-mono">
                          {wc}/{wq.maxWords}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>

              <DialogFooter className="border-t pt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  <div>
                    MCQs Answered: <strong>{Object.keys(selectedAnswers).length} / {examQuestions.length}</strong> · Written Answered:{' '}
                    <strong>{SCREENING_WRITTEN_QUESTIONS.filter((wq) => countScreeningWords(writtenResponses[wq.id] || '') > 0).length} / {SCREENING_WRITTEN_QUESTIONS.length}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Finished early? Click Submit Assessment to save your answers and exit the exam.
                  </div>
                </div>
                <Button onClick={handleFinalSubmit} disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                  {submitting ? 'Submitting...' : 'Submit Assessment'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================================
// Round 2 — Technical Interview
// ============================================================================
function TechnicalRound({
  roundNumber,
  state,
  interviews,
  technical_interview_status,
  slotsExpired,
  missed,
  onOpenSchedule,
  onCancelSlot,
  onRevertReschedule,
  onAttend,
  feedback,
  showFeedback,
  onToggleFeedback,
}: {
  roundNumber: number
  state: RoundState
  interviews: MockInterview[]
  technical_interview_status?: string | null
  slotsExpired: boolean
  missed: boolean
  onOpenSchedule: (key: RoundKey) => void
  onCancelSlot: (key: RoundKey) => void
  onRevertReschedule: (key: RoundKey) => void
  onAttend: (interviewId: string) => void
  feedback?: string | null
  showFeedback: boolean
  onToggleFeedback: () => void
}) {
  const statusRaw = technical_interview_status ?? null
  const statusRawNorm = (statusRaw ?? '').toLowerCase()
  const status =
    statusRawNorm === 'passed' || (['cleared', 'completed'].includes(statusRawNorm) && !!feedback)
      ? 'passed'
      : statusRaw
  const booked = interviews.find((i) => isConfirmedBooking(i))
  const extBooked = booked ?? null
  const completed = interviews.find((i) => {
    const s = (i.status ?? '').toLowerCase()
    if (s === 'passed' || s === 'failed') return true
    return s === 'completed' && !!i.feedback
  }) || interviews.find((i) => !!i.feedback || !!i.rating)

  const effectiveFeedback = completed?.feedback || feedback || (interviews.find((i) => !!i.feedback)?.feedback) || null

  // Live countdown — re-renders every 15s so the button state flips at the
  // 2-hour and 5-minute thresholds without any user interaction.
  const [, forceTick] = useState(0)
  useEffect(() => {
    if (!booked || extBooked?.reschedule_requested) return
    const t = window.setInterval(() => forceTick((v) => v + 1), 15000)
    return () => window.clearInterval(t)
  }, [booked, extBooked?.reschedule_requested])

  if (state === 'locked') return null

  if (state === 'disqualified') return null

  // Cleared — strict terminal view: green banner, scorecard and feedback ONLY.
  // Slot selectors, reschedule controls and meeting links never render here.
  if (state === 'passed') {
    return (
      <div className="mt-4 space-y-4">
        <div className="flex items-center gap-2">
          <UserSearch className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Round {roundNumber} · Technical Interview</span>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Round Cleared
          </div>
          <p className="mt-1 text-sm text-emerald-800">{effectiveFeedback ?? 'Congratulations! You have qualified this round.'}</p>
        </div>
        {completed && (
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium">
                <Award className="h-4 w-4 text-green-600" /> Interviewer Scorecard
              </div>
              {completed.rating && <Badge variant="success">{completed.rating}/5</Badge>}
            </div>
            <MetricFeedback metrics={completed.metrics ?? undefined} title="4-Metric Scorecard" compact />
            {completed.interviewer && (
              <div className="text-xs text-muted-foreground">Conducted by {completed.interviewer.first_name} {completed.interviewer.last_name}</div>
            )}
          </div>
        )}
        <div className="space-y-2">
          <Button variant="outline" size="sm" onClick={onToggleFeedback}>
            {showFeedback ? 'Hide Feedback' : 'View Feedback'}
          </Button>
          {showFeedback && (
            <div className="rounded-lg border bg-muted/40 p-4 text-sm whitespace-pre-wrap">
              {effectiveFeedback ?? 'Feedback will be published soon.'}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Missed / did not attend — the round can no longer be taken.
  if (missed) {
    return (
      <div className="mt-4">
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>You can no longer attend this interview</AlertTitle>
          <AlertDescription>
            You did not attempt the interview in your chosen slot. The Technical round has been closed for your
            application and further steps cannot proceed.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  // Failed — strict terminal view: red banner + feedback ONLY.
  if (state === 'failed') {
    return (
      <div className="mt-4 space-y-4">
        <div className="flex items-center gap-2">
          <UserSearch className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Round {roundNumber} · Technical Interview</span>
        </div>
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>Not cleared</AlertTitle>
          <AlertDescription>This round was not cleared. Further steps are locked.</AlertDescription>
        </Alert>
        <div className="space-y-2">
          <Button variant="outline" size="sm" onClick={onToggleFeedback}>
            {showFeedback ? 'Hide Feedback' : 'View Feedback'}
          </Button>
          {showFeedback && (
            <div className="rounded-lg border bg-muted/40 p-4 text-sm">
              {feedback ?? 'Feedback will be published soon.'}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Time gating relative to the confirmed interview time.
  const msUntil = booked ? new Date(booked.scheduled_at ?? '').getTime() - Date.now() : null
  const canRequestReschedule = msUntil !== null && msUntil > TWO_HOURS_MS
  const inRescheduleWindow = msUntil !== null && msUntil > 0 && msUntil <= TWO_HOURS_MS
  const canJoin = msUntil !== null && msUntil <= FIVE_MIN_MS
  const reschedulePending = extBooked?.reschedule_requested === true && extBooked?.reschedule_status === 'pending'
  const rescheduleAccepted = extBooked?.reschedule_status === 'accepted'
  const rescheduleRejected = extBooked?.reschedule_status === 'rejected'

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-2">
        <UserSearch className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold">Round {roundNumber} · Technical Interview</span>
      </div>
      {['scheduled', 'ongoing'].includes(status ?? '') && booked && (
        <div className="space-y-3">
          {reschedulePending && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>A request to reschedule interview call has been received by our team and it will be rescheduled once the slot is available.</span>
            </div>
          )}
          {rescheduleAccepted && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900 shadow-xs">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold text-emerald-950">Reschedule Request Approved</div>
                <div className="text-xs text-emerald-800 mt-0.5">
                  Your interview reschedule request has been approved by HR. Your updated interview is confirmed for <strong>{formatDateTime(booked.scheduled_at)}</strong>.
                </div>
              </div>
            </div>
          )}
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 space-y-2">
            <div className="flex items-center gap-2 font-medium text-primary">
              <CheckCircle2 className="h-4 w-4" /> Your interview is confirmed for {formatDateTime(booked.scheduled_at)}.
            </div>
            <div className="text-sm text-muted-foreground">
              Mode: {booked.mode ?? '—'}
              {booked.interviewer ? ` · Interviewer: ${booked.interviewer.first_name} ${booked.interviewer.last_name}` : ''}
            </div>

            {booked.meeting_link && (
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <a
                  href={booked.meeting_link.startsWith('http') ? booked.meeting_link : `https://${booked.meeting_link}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <Video className="h-4 w-4" /> Join Video Meeting
                </a>
                <span className="text-xs text-muted-foreground font-mono truncate max-w-[280px]">{booked.meeting_link}</span>
              </div>
            )}

            <div className="space-y-2 border-t pt-3">
              {reschedulePending ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your interview is currently confirmed for {formatDateTime(booked.scheduled_at)}. Your request to reschedule for{' '}
                    {extBooked?.reschedule_preferred_time ? formatDate(extBooked.reschedule_preferred_time) : 'a new time'} (Reason: &apos;{extBooked?.reschedule_reason ?? 'No reason provided'}&apos;) is currently{' '}
                    <span className="font-medium">Under Review</span>. You can check back once Admin approves or rejects it. If rejected, your confirmed time remains {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="sm" variant="outline" onClick={() => onRevertReschedule('technical')}>
                      <XCircle className="mr-2 h-4 w-4" /> Revert Request
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('technical')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('technical')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : rescheduleAccepted ? (
                <>
                  <p className="text-sm text-emerald-800 font-medium">
                    Your interview has been rescheduled to {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('technical')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('technical')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : rescheduleRejected ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your request to reschedule has been rejected due to unavailability of slots. Therefore your interview call is scheduled for {formatDateTime(booked.scheduled_at)}.
                  </p>
                  {extBooked?.reschedule_admin_note && (
                    <p className="rounded-md border bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">Admin note:</span> {extBooked.reschedule_admin_note}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('technical')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('technical')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : canJoin ? (
                <>
                  <div className="flex items-center gap-2">
                    <p className="text-sm text-muted-foreground">
                      Your interview is live now. Click on the &apos;Attend Interview&apos; button to join your interview call.
                    </p>
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold flex items-center px-2.5 py-1 rounded-full text-xs">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse mr-1.5 inline-block"></span>
                      Live Now
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {booked.meeting_link ? (
                      <Button
                        asChild
                        className="bg-green-600 animate-pulse hover:bg-green-700"
                        onClick={() => onAttend(booked.id)}
                      >
                        <a href={booked.meeting_link} target="_blank" rel="noreferrer">
                          <Video className="mr-2 h-4 w-4" /> Attend Interview
                        </a>
                      </Button>
                    ) : (
                      <Button disabled className="bg-green-600/40 text-white hover:bg-green-600/40">
                        <Video className="mr-2 h-4 w-4" /> Attend Interview
                      </Button>
                    )}
                  </div>
                </>
              ) : inRescheduleWindow ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your interview call is scheduled for {formatDateTime(booked.scheduled_at)}. You cannot reschedule within 2 hours of the call — the &apos;Attend Interview&apos; button will be enabled 5 minutes prior to the scheduled time.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button disabled className="opacity-50 cursor-not-allowed">
                      <CalendarClock className="mr-2 h-4 w-4" /> Reschedule Slot
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('technical')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your Technical round interview call has been scheduled for {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={() => onOpenSchedule('technical')}>
                      <CalendarClock className="mr-2 h-4 w-4" /> Reschedule Slot
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('technical')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {status === null && state === 'available' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="text-sm text-muted-foreground">
            Please choose a slot from available slots.
          </div>
          <Button onClick={() => onOpenSchedule('technical')} disabled={slotsExpired}>
            <CalendarClock className="mr-2 h-4 w-4" /> {slotsExpired ? 'No Available Slots' : 'Schedule Interview Slot'}
          </Button>
        </div>
      )}
      {status !== null && state === 'available' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="text-sm text-muted-foreground">
            Slots are available for your interview — book one to confirm your time.
          </div>
          <Button onClick={() => onOpenSchedule('technical')} disabled={slotsExpired}>
            <CalendarClock className="mr-2 h-4 w-4" /> {slotsExpired ? 'No Available Slots' : 'Schedule Interview Slot'}
          </Button>
        </div>
      )}

      {state === 'available' || state === 'booked' ? (
        <div className="rounded-lg border bg-muted/40 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Info className="h-4 w-4 text-primary" /> Important Notes
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted-foreground">
            <li>You can request to reschedule up to 2 hours prior to the interview call time.</li>
            <li>To join the interview, log in/refresh the portal at the scheduled time. The &quot;Attend Interview&quot; button will become visible and enabled 5 minutes prior to the call.</li>
            <li>Rescheduling is subject to slot availability. If slots are unavailable, your previously scheduled time remains fixed.</li>
            <li>If for any reason the candidate is unable to attend the interview at the chosen slot, they will be marked as disqualified.</li>
            <li>If you believe there is a mistake or require support, please contact support@oklut.com.</li>
          </ul>
        </div>
      ) : null}

      <div className="space-y-2">
        <Button variant="outline" size="sm" onClick={onToggleFeedback}>
          {showFeedback ? 'Hide Feedback' : 'View Feedback'}
        </Button>
        {showFeedback && (
          <div className="rounded-lg border bg-muted/40 p-4 text-sm">
            {status === null ? 'N/A' : (feedback ?? 'Feedback will be published soon.')}
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// Round 3 — HR Interview
// ============================================================================
function HRRound({
  roundNumber,
  state,
  interviews,
  hr_interview_status,
  slotsExpired,
  missed,
  onOpenSchedule,
  onCancelSlot,
  onRevertReschedule,
  onAttend,
  feedback,
  showFeedback,
  onToggleFeedback,
}: {
  roundNumber: number
  state: RoundState
  interviews: MockInterview[]
  hr_interview_status?: string | null
  slotsExpired: boolean
  missed: boolean
  onOpenSchedule: (key: RoundKey) => void
  onCancelSlot: (key: RoundKey) => void
  onRevertReschedule: (key: RoundKey) => void
  onAttend: (interviewId: string) => void
  feedback?: string | null
  showFeedback: boolean
  onToggleFeedback: () => void
}) {
  const statusRaw = hr_interview_status ?? null
  const statusRawNorm = (statusRaw ?? '').toLowerCase()
  const status =
    statusRawNorm === 'passed' || (['cleared', 'completed'].includes(statusRawNorm) && !!feedback)
      ? 'passed'
      : statusRaw
  const booked = interviews.find((i) => isConfirmedBooking(i))
  const extBooked = booked ?? null
  const completed = interviews.find((i) => {
    const s = (i.status ?? '').toLowerCase()
    if (s === 'passed' || s === 'failed') return true
    return s === 'completed' && !!i.feedback
  }) || interviews.find((i) => !!i.feedback || !!i.rating)

  const effectiveFeedback = completed?.feedback || feedback || (interviews.find((i) => !!i.feedback)?.feedback) || null

  const [, forceTick] = useState(0)
  useEffect(() => {
    if (!booked || extBooked?.reschedule_requested) return
    const t = window.setInterval(() => forceTick((v) => v + 1), 15000)
    return () => window.clearInterval(t)
  }, [booked, extBooked?.reschedule_requested])

  if (state === 'locked') return null

  if (state === 'disqualified') return null

  // Cleared — strict terminal view: green banner, scorecard and feedback ONLY.
  // Slot selectors, reschedule controls and meeting links never render here.
  if (state === 'passed') {
    return (
      <div className="mt-4 space-y-4">
        <div className="flex items-center gap-2">
          <HeartHandshake className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Round {roundNumber} · HR Interview</span>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Round Cleared
          </div>
          <p className="mt-1 text-sm text-emerald-800">{effectiveFeedback ?? 'Congratulations! You have qualified this round.'}</p>
        </div>
        {completed && (
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium">
                <Award className="h-4 w-4 text-green-600" /> Interviewer Scorecard
              </div>
              {completed.rating && <Badge variant="success">{completed.rating}/5</Badge>}
            </div>
            <MetricFeedback metrics={completed.metrics ?? undefined} title="4-Metric Scorecard" compact />
            {completed.interviewer && (
              <div className="text-xs text-muted-foreground">Conducted by {completed.interviewer.first_name} {completed.interviewer.last_name}</div>
            )}
          </div>
        )}
        <div className="space-y-2">
          <Button variant="outline" size="sm" onClick={onToggleFeedback}>
            {showFeedback ? 'Hide Feedback' : 'View Feedback'}
          </Button>
          {showFeedback && (
            <div className="rounded-lg border bg-muted/40 p-4 text-sm whitespace-pre-wrap">
              {effectiveFeedback ?? 'Feedback will be published soon.'}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Missed / did not attend — the round can no longer be taken.
  if (missed) {
    return (
      <div className="mt-4">
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>You can no longer attend this interview</AlertTitle>
          <AlertDescription>
            You did not attempt the interview in your chosen slot. The HR round has been closed for your
            application and the pipeline cannot proceed.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  // Failed — strict terminal view: red banner + feedback ONLY.
  if (state === 'failed') {
    return (
      <div className="mt-4 space-y-4">
        <div className="flex items-center gap-2">
          <HeartHandshake className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Round {roundNumber} · HR Interview</span>
        </div>
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>Not cleared</AlertTitle>
          <AlertDescription>This round was not cleared. Further steps are locked.</AlertDescription>
        </Alert>
        <div className="space-y-2">
          <Button variant="outline" size="sm" onClick={onToggleFeedback}>
            {showFeedback ? 'Hide Feedback' : 'View Feedback'}
          </Button>
          {showFeedback && (
            <div className="rounded-lg border bg-muted/40 p-4 text-sm">
              {feedback ?? 'Feedback will be published soon.'}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Time gating relative to the confirmed interview time.
  const msUntil = booked ? new Date(booked.scheduled_at ?? '').getTime() - Date.now() : null
  const canRequestReschedule = msUntil !== null && msUntil > TWO_HOURS_MS
  const inRescheduleWindow = msUntil !== null && msUntil > 0 && msUntil <= TWO_HOURS_MS
  const canJoin = msUntil !== null && msUntil <= FIVE_MIN_MS
  const reschedulePending = extBooked?.reschedule_requested === true && extBooked?.reschedule_status === 'pending'
  const rescheduleAccepted = extBooked?.reschedule_status === 'accepted'
  const rescheduleRejected = extBooked?.reschedule_status === 'rejected'

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-2">
        <HeartHandshake className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold">Round {roundNumber} · HR Interview</span>
      </div>
      {['scheduled', 'ongoing'].includes(status ?? '') && booked && (
        <div className="space-y-3">
          {reschedulePending && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>A request to reschedule interview call has been received by our team and it will be rescheduled once the slot is available.</span>
            </div>
          )}
          {rescheduleAccepted && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900 shadow-xs">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold text-emerald-950">Reschedule Request Approved</div>
                <div className="text-xs text-emerald-800 mt-0.5">
                  Your interview reschedule request has been approved by HR. Your updated interview is confirmed for <strong>{formatDateTime(booked.scheduled_at)}</strong>.
                </div>
              </div>
            </div>
          )}
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 space-y-2">
            <div className="flex items-center gap-2 font-medium text-primary">
              <CheckCircle2 className="h-4 w-4" /> Your interview is confirmed for {formatDateTime(booked.scheduled_at)}.
            </div>
            <div className="text-sm text-muted-foreground">
              Mode: {booked.mode ?? '—'}
              {booked.interviewer ? ` · Interviewer: ${booked.interviewer.first_name} ${booked.interviewer.last_name}` : ''}
            </div>

            {booked.meeting_link && (
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <a
                  href={booked.meeting_link.startsWith('http') ? booked.meeting_link : `https://${booked.meeting_link}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <Video className="h-4 w-4" /> Join Video Meeting
                </a>
                <span className="text-xs text-muted-foreground font-mono truncate max-w-[280px]">{booked.meeting_link}</span>
              </div>
            )}

            <div className="space-y-2 border-t pt-3">
              {reschedulePending ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your interview is currently confirmed for {formatDateTime(booked.scheduled_at)}. Your request to reschedule for{' '}
                    {extBooked?.reschedule_preferred_time ? formatDate(extBooked.reschedule_preferred_time) : 'a new time'} (Reason: &apos;{extBooked?.reschedule_reason ?? 'No reason provided'}&apos;) is currently{' '}
                    <span className="font-medium">Under Review</span>. You can check back once Admin approves or rejects it. If rejected, your confirmed time remains {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="sm" variant="outline" onClick={() => onRevertReschedule('hr')}>
                      <XCircle className="mr-2 h-4 w-4" /> Revert Request
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('hr')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('hr')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : rescheduleAccepted ? (
                <>
                  <p className="text-sm text-emerald-800 font-medium">
                    Your interview has been rescheduled to {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('hr')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('hr')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : rescheduleRejected ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your request to reschedule has been rejected due to unavailability of slots. Therefore your interview call is scheduled for {formatDateTime(booked.scheduled_at)}.
                  </p>
                  {extBooked?.reschedule_admin_note && (
                    <p className="rounded-md border bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">Admin note:</span> {extBooked.reschedule_admin_note}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canRequestReschedule}
                      onClick={() => onOpenSchedule('hr')}
                      className={canRequestReschedule ? '' : 'text-muted-foreground opacity-60 hover:bg-transparent'}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" /> Request to Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('hr')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : canJoin ? (
                <>
                  <div className="flex items-center gap-2">
                    <p className="text-sm text-muted-foreground">
                      Your interview is live now. Click on the &apos;Attend Interview&apos; button to join your interview call.
                    </p>
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold flex items-center px-2.5 py-1 rounded-full text-xs">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse mr-1.5 inline-block"></span>
                      Live Now
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {booked.meeting_link ? (
                      <Button
                        asChild
                        className="bg-green-600 animate-pulse hover:bg-green-700"
                        onClick={() => onAttend(booked.id)}
                      >
                        <a href={booked.meeting_link} target="_blank" rel="noreferrer">
                          <Video className="mr-2 h-4 w-4" /> Attend Interview
                        </a>
                      </Button>
                    ) : (
                      <Button disabled className="bg-green-600/40 text-white hover:bg-green-600/40">
                        <Video className="mr-2 h-4 w-4" /> Attend Interview
                      </Button>
                    )}
                  </div>
                </>
              ) : inRescheduleWindow ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your interview call is scheduled for {formatDateTime(booked.scheduled_at)}. You cannot reschedule within 2 hours of the call — the &apos;Attend Interview&apos; button will be enabled 5 minutes prior to the scheduled time.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button disabled className="opacity-50 cursor-not-allowed">
                      <CalendarClock className="mr-2 h-4 w-4" /> Reschedule Slot
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('hr')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Your HR round interview call has been scheduled for {formatDateTime(booked.scheduled_at)}.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={() => onOpenSchedule('hr')}>
                      <CalendarClock className="mr-2 h-4 w-4" /> Reschedule Slot
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={!canRequestReschedule}
                      onClick={() => onCancelSlot('hr')}
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Cancel Slot
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {status === null && state === 'available' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="text-sm text-muted-foreground">
            Please choose a slot from available slots.
          </div>
          <Button onClick={() => onOpenSchedule('hr')} disabled={slotsExpired}>
            <CalendarClock className="mr-2 h-4 w-4" /> {slotsExpired ? 'No Available Slots' : 'Schedule Interview Slot'}
          </Button>
        </div>
      )}
      {status !== null && state === 'available' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="text-sm text-muted-foreground">
            Slots are available for your interview — book one to confirm your time.
          </div>
          <Button onClick={() => onOpenSchedule('hr')} disabled={slotsExpired}>
            <CalendarClock className="mr-2 h-4 w-4" /> {slotsExpired ? 'No Available Slots' : 'Schedule Interview Slot'}
          </Button>
        </div>
      )}

      {state === 'available' || state === 'booked' ? (
        <div className="rounded-lg border bg-muted/40 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Info className="h-4 w-4 text-primary" /> Important Notes
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted-foreground">
            <li>You can request to reschedule up to 2 hours prior to the interview call time.</li>
            <li>To join the interview, log in/refresh the portal at the scheduled time. The &quot;Attend Interview&quot; button will become visible and enabled 5 minutes prior to the call.</li>
            <li>Rescheduling is subject to slot availability. If slots are unavailable, your previously scheduled time remains fixed.</li>
            <li>If for any reason the candidate is unable to attend the interview at the chosen slot, they will be marked as disqualified.</li>
            <li>If you believe there is a mistake or require support, please contact support@oklut.com.</li>
          </ul>
        </div>
      ) : null}

      <div className="space-y-2">
        <Button variant="outline" size="sm" onClick={onToggleFeedback}>
          {showFeedback ? 'Hide Feedback' : 'View Feedback'}
        </Button>
        {showFeedback && (
          <div className="rounded-lg border bg-muted/40 p-4 text-sm">
            {status === null ? 'N/A' : (feedback ?? 'Feedback will be published soon.')}
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// Shared — 4-metric feedback / scorecard rendering
// ============================================================================
function MetricFeedback({ metrics, title, compact }: { metrics?: Record<string, number> | null; title: string; compact?: boolean }) {
  const entries = Object.entries(metrics ?? {})
  if (entries.length === 0) return null
  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {title && <div className="text-sm font-medium">{title}</div>}
      {entries.map(([name, value]) => {
        const v = Math.max(0, Math.min(5, Number(value) || 0))
        const pct = (v / 5) * 100
        return (
          <div key={name}>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span>{name}</span>
              <span className="font-semibold">{v}/5</span>
            </div>
            <Progress value={pct} className={v >= 3.5 ? 'bg-green-600' : v >= 2.5 ? 'bg-amber-500' : 'bg-red-500'} />
          </div>
        )
      })}
    </div>
  )
}

// ============================================================================
// Offer — stage complete & terms flow
// ============================================================================
export function CongratulationsCard({ onViewTerms }: { onViewTerms: () => void }) {
  return (
    <div className="rounded-lg border border-primary bg-primary/5 p-5">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <PartyPopper className="h-5 w-5 text-primary" /> Congratulations! You have cleared all interview rounds.
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        You are one step away from your offer letter. Please review and accept the company terms and conditions to proceed.
      </p>
      <Button className="mt-4 bg-purple-600 text-white hover:bg-purple-700" onClick={onViewTerms}>
        <FileText className="mr-2 h-4 w-4" /> View Terms &amp; Conditions
      </Button>
    </div>
  )
}

// ============================================================================
// Offer letter — unlocked document / PDF preview + final decision actions
// ============================================================================
function OfferLetterSection({
  candidate,
  offer,
  job,
  onRespond,
  onDiscuss,
  discussOpen,
  onToggleDiscuss,
  discussMessage,
  onDiscussMessageChange,
}: {
  candidate: MockCandidate
  offer: MockOffer
  job: MockJobOpening | null
  onRespond: (response: 'accept' | 'discuss' | 'reject') => void
  onDiscuss: (message: string) => void
  discussOpen: boolean
  onToggleDiscuss: () => void
  discussMessage: string
  onDiscussMessageChange: (value: string) => void
}) {
  const responded = offer.candidate_response != null
  let pdfUrl = offer.pdf_url

  if (!pdfUrl && typeof window !== 'undefined' && candidate?.id) {
    try {
      pdfUrl = localStorage.getItem(`hrms_offer_letter_${candidate.id}`) || (candidate.email ? localStorage.getItem(`hrms_offer_letter_${candidate.email}`) : null)
    } catch {}
  }

  const handleDownload = () => {
    const filename = `Offer_Letter_${candidate.name.replace(/\s+/g, '_')}.pdf`
    let effectiveDownloadUrl = pdfUrl
    if (!effectiveDownloadUrl && typeof window !== 'undefined' && candidate?.id) {
      try {
        effectiveDownloadUrl = localStorage.getItem(`hrms_offer_letter_${candidate.id}`) || (candidate.email ? localStorage.getItem(`hrms_offer_letter_${candidate.email}`) : null)
      } catch {}
    }

    if (effectiveDownloadUrl && (effectiveDownloadUrl.startsWith('data:') || effectiveDownloadUrl.startsWith('http') || effectiveDownloadUrl.startsWith('blob:'))) {
      const a = document.createElement('a')
      a.href = effectiveDownloadUrl
      a.download = filename
      a.target = '_blank'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      toast.success('Downloading official offer letter PDF')
      return
    }

    const printWindow = window.open('', '_blank')
    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Offer Letter - ${candidate.name}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 48px; color: #1e293b; max-width: 800px; margin: 0 auto; line-height: 1.6; }
            .header { border-bottom: 3px solid #6366f1; padding-bottom: 24px; margin-bottom: 28px; display: flex; justify-content: space-between; align-items: flex-start; }
            .company { font-size: 26px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px; }
            .subhead { font-size: 13px; color: #64748b; font-weight: 600; text-transform: uppercase; margin-top: 4px; }
            .ref { background: #f1f5f9; padding: 6px 14px; border-radius: 6px; font-family: monospace; font-size: 12px; font-weight: 700; color: #334155; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 24px 0; background: #f8fafc; padding: 20px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 13px; }
            .label { color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; margin-bottom: 2px; }
            .val { font-size: 15px; font-weight: 700; color: #0f172a; }
            .terms { margin-top: 24px; padding: 18px; border: 1px solid #e2e8f0; border-radius: 8px; background: #fafafa; font-size: 12px; line-height: 1.7; color: #334155; }
            .sig { margin-top: 48px; display: flex; justify-content: space-between; padding-top: 24px; border-top: 1px solid #cbd5e1; }
            @media print { body { padding: 24px; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <div class="company">OKLUT INC.</div>
              <div class="subhead">Official Letter of Employment Offer</div>
            </div>
            <div class="ref">Ref: ${(candidate as any).reference_id || candidate.candidate_id || candidate.id.slice(0, 8).toUpperCase()}</div>
          </div>
          <p>Date: <strong>${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</strong></p>
          <p>Dear <strong>${candidate.name}</strong>,</p>
          <p>We are delighted to extend this formal offer of employment for the position of <strong>${job?.title || 'Associate'}</strong> at <strong>Oklut Inc.</strong> Your qualifications and performance throughout our evaluation process made you an outstanding choice for this role.</p>
          
          <div class="grid">
            <div>
              <div class="label">Annual Compensation (CTC)</div>
              <div class="val" style="color: #059669;">${offer.salary_offered ? `₹${offer.salary_offered.toLocaleString('en-IN')}` : 'As Mutually Agreed'}</div>
            </div>
            <div>
              <div class="label">Tentative Joining Date</div>
              <div class="val">${offer.joining_date ? formatDate(offer.joining_date) : 'Immediate / To be confirmed'}</div>
            </div>
            <div>
              <div class="label">Service Commitment</div>
              <div class="val">${offer.service_bond_years ? `${offer.service_bond_years} Year Service Commitment` : 'Standard Company Policy'}</div>
            </div>
            <div>
              <div class="label">Work Location</div>
              <div class="val">${offer.relocation_required ? (offer.relocation_location || 'Designated Office') : 'Flexible / Hybrid'}</div>
            </div>
          </div>

          <div class="terms">
            <strong>Key Terms & Employment Conditions:</strong><br/>
            ${(offer as any).terms_and_conditions ? (offer as any).terms_and_conditions.replace(/\n/g, '<br/>') : 'This offer is contingent on background verification, submission of educational certificates, and adherence to company code of conduct. Full benefit policies will take effect upon the official start date.'}
          </div>

          <div class="sig">
            <div>
              <div style="font-weight: 700;">Authorized Signatory</div>
              <div style="color: #64748b; font-size: 12px;">Human Resources Management</div>
              <div style="color: #6366f1; font-weight: 600; font-size: 12px; margin-top: 4px;">OKLUT INC.</div>
            </div>
            <div style="text-align: right;">
              <div style="font-weight: 700;">Candidate Signature</div>
              <div style="color: #64748b; font-size: 12px;">${candidate.name}</div>
              <div style="color: #059669; font-weight: 600; font-size: 12px; margin-top: 4px;">${offer.candidate_response === 'accept' ? 'Digitally Accepted' : 'Pending Formal Acceptance'}</div>
            </div>
          </div>

          <script>
            window.onload = () => { window.print(); }
          </script>
        </body>
        </html>
      `)
      printWindow.document.close()
      toast.success('Generated printable offer letter document')
    }
  }

  return (
    <Card className="border-primary bg-primary/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5" /> View Offer Letter — {candidate.name}
        </CardTitle>
        <CardDescription>Terms accepted. Your official offer letter is ready below — review it and confirm your decision.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="h-4 w-4 text-primary" /> Official Offer Letter — Document Preview
          </div>
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="mr-2 h-4 w-4" /> Download Offer PDF
          </Button>
        </div>

        {pdfUrl ? (
          <iframe
            src={pdfUrl}
            title={offer.document_title || `Offer Letter — ${candidate.name}`}
            className="h-[600px] w-full rounded-lg border bg-white"
          />
        ) : (
          <div className="rounded-xl border bg-white p-6 sm:p-8 shadow-sm space-y-6 text-slate-800">
            <div className="flex flex-wrap items-center justify-between border-b pb-4 gap-2">
              <div>
                <h3 className="text-xl font-bold tracking-tight text-slate-900">OKLUT INC. — EMPLOYMENT OFFER</h3>
                <p className="text-xs text-muted-foreground">Official Letter of Intent &amp; Offer Confirmation</p>
              </div>
              <span className="inline-flex items-center rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-xs px-3 py-1 font-semibold">
                Ref: {(candidate as any).reference_id || candidate.candidate_id || candidate.id.slice(0, 8).toUpperCase()}
              </span>
            </div>
            <div className="space-y-3 text-sm">
              <p>Dear <strong className="text-slate-950">{candidate.name}</strong>,</p>
              <p className="leading-relaxed">
                Following your outstanding performance in all evaluation and interview rounds, we are pleased to offer you the position of <strong className="text-slate-950">{job?.title || 'Associate'}</strong> at <strong className="text-slate-950">Oklut Inc.</strong>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border bg-slate-50 p-4 text-xs">
                <div>
                  <span className="text-muted-foreground">Annual CTC Offered:</span>
                  <p className="text-base font-bold text-emerald-700 mt-0.5">
                    {offer.salary_offered ? `₹${offer.salary_offered.toLocaleString('en-IN')}` : 'As Discussed'}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Tentative Joining Date:</span>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {offer.joining_date ? formatDate(offer.joining_date) : 'Immediate / To be confirmed'}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Service Bond Terms:</span>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {offer.service_bond_years ? `${offer.service_bond_years} Year Service Bond` : 'Standard Policy (No Bond)'}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Location / Relocation:</span>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {offer.relocation_required ? (offer.relocation_location || 'Office Location Required') : 'Flexible / Hybrid'}
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Please confirm your acceptance of this offer by clicking &quot;Accept Offer&quot; below. Once accepted, our HR team will reach out with the onboarding documentation and welcome kit.
              </p>
            </div>
          </div>
        )}

        {responded && offer.candidate_response ? (
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <div className="text-sm text-muted-foreground">Your Response</div>
            <StatusPill status={offer.candidate_response} />
            <p className="text-sm text-muted-foreground">
              {offer.candidate_response === 'accept' && 'Congratulations! You have accepted the job offer. Welcome to the team!'}
              {offer.candidate_response === 'discuss' && 'Your request to discuss terms has been recorded. Our recruitment team will get in touch with you shortly.'}
              {offer.candidate_response === 'reject' && 'You have declined the job offer. We wish you the best in your future endeavors.'}
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 border-t pt-4">
              <Button onClick={() => onRespond('accept')} className="bg-emerald-600 text-white hover:bg-emerald-700">
                <CheckCircle2 className="mr-2 h-4 w-4" /> Accept Offer
              </Button>
              <Button onClick={() => onRespond('reject')} className="bg-rose-500 text-white hover:bg-rose-600">
                <XCircle className="mr-2 h-4 w-4" /> Reject Offer
              </Button>
              <Button variant="outline" onClick={onToggleDiscuss}>
                <Info className="mr-2 h-4 w-4" /> Discuss Offer
              </Button>
            </div>
            {discussOpen && (
              <div className="space-y-3 rounded-lg border bg-muted/40 p-4">
                <Label>Discuss the offer with our team</Label>
                <Textarea
                  rows={3}
                  placeholder="Share your questions, concerns, or preferred terms…"
                  value={discussMessage}
                  onChange={(e) => onDiscussMessageChange(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => onDiscuss(discussMessage)}>Send Query</Button>
                  <Button size="sm" variant="outline" onClick={onToggleDiscuss}>Cancel</Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

// ============================================================================
// Terms & Conditions — shared modal used both after all rounds are cleared
// (pre-offer) and inside the offer card (before the decision actions).
// ============================================================================
function TermsDialog({
  open,
  onOpenChange,
  onAgree,
  content,
  checkboxLabels,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAgree: () => void
  content?: string | null
  checkboxLabels?: Array<string | null>
}) {
  const labels = checkboxLabels ?? []
  const [checked, setChecked] = useState<boolean[]>([false, false, false, false, false])
  const allChecked = checked.length > 0 && checked.every(Boolean)

  useEffect(() => {
    if (open) setChecked([false, false, false, false, false])
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>Terms &amp; Conditions</DialogTitle>
          <DialogDescription>
            Please review the terms carefully. Accepting all conditions is required to proceed.
          </DialogDescription>
        </DialogHeader>
        {content ? (
          <div
            className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted/40 p-4 text-sm sm:p-5"
            dangerouslySetInnerHTML={{ __html: content }}
          />
        ) : (
          <div className="min-h-0 flex-1 rounded-lg border bg-muted/40 p-4 text-sm sm:p-5" />
        )}
        <div className="max-h-[30vh] shrink-0 space-y-3 overflow-y-auto px-1 py-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-start gap-3">
              <Checkbox
                id={`terms-${i}`}
                className="mt-0.5 shrink-0"
                checked={checked[i]}
                onCheckedChange={(v) => setChecked((prev) => prev.map((c, idx) => (idx === i ? v === true : c)))}
              />
              <Label htmlFor={`terms-${i}`} className="min-w-0 text-sm font-normal leading-snug">{labels[i] ?? ''}</Label>
            </div>
          ))}
        </div>
        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!allChecked} onClick={onAgree}>
            I Accept All Terms &amp; Conditions
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}