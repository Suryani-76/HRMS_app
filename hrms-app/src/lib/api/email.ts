/**
 * HRMS OKLUT — Email & Notification Service
 * Supports transactional emails for Candidates, Recruitment, and Workforce.
 */

import { supabase } from '@/lib/supabase'
import type { JobOpening } from '@/lib/database.types'
import { INITIAL_EMPLOYEES } from '@/lib/seed-data'

export interface CandidateApplicationEmailPayload {
  candidateName: string
  candidateEmail: string
  jobTitle: string
  referenceId: string
  dateOfBirth?: string
  candidatePortalUrl?: string
  passwordPin?: string
}

export interface InterviewEmailPayload {
  candidateName: string
  candidateEmail: string
  jobTitle: string
  roundName: string
  scheduledAt: string
  meetingLink?: string
  interviewerName?: string
}

export interface OfferEmailPayload {
  candidateName: string
  candidateEmail: string
  jobTitle: string
  annualSalary?: string | number
  joiningDate?: string
  candidatePortalUrl?: string
}

export const DEFAULT_CANDIDATE_PORTAL_URL =
  typeof window !== 'undefined' && window.location?.origin
    ? `${window.location.origin}/candidate-portal`
    : 'http://localhost:5174/candidate-portal'
export const DEFAULT_SENDER_EMAIL = 'hr@oklut.com'
export const DEFAULT_SENDER_NAME = 'OKLUT Human Resources'

/**
 * Generate standard HTML template for candidate application confirmation
 */
export function generateCandidateApplicationHtml(payload: CandidateApplicationEmailPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.candidatePortalUrl)
  const dobText = payload.dateOfBirth
    ? `${payload.dateOfBirth} (Format: YYYY-MM-DD / DDMMYYYY)`
    : 'Your Date of Birth (Format: DD/MM/YYYY or YYYY-MM-DD)'

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Application Received — ${payload.jobTitle}</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <!-- Header -->
    <tr>
      <td style="background:linear-gradient(135deg, #4f46e5 0%, #3730a3 100%);padding:36px 32px;text-align:center;">
        <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">OKLUT HRMS</h1>
        <p style="margin:8px 0 0 0;color:#e0e7ff;font-size:14px;">Talent Acquisition & Careers</p>
      </td>
    </tr>

    <!-- Body Content -->
    <tr>
      <td style="padding:36px 32px;">
        <h2 style="margin:0 0 16px 0;font-size:20px;font-weight:600;color:#0f172a;">Application Confirmation</h2>
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#475569;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#475569;">
          Thank you for applying for the <strong>${payload.jobTitle}</strong> role at <strong>OKLUT</strong>! We have received your application and our talent team is reviewing your profile.
        </p>

        <!-- Details Card -->
        <table width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;border-radius:8px;padding:20px;margin:24px 0;border-left:4px solid #4f46e5;">
          <tr>
            <td style="padding:6px 0;font-size:14px;color:#64748b;">Applied Role:</td>
            <td style="padding:6px 0;font-size:14px;font-weight:600;color:#0f172a;text-align:right;">${payload.jobTitle}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:14px;color:#64748b;">Application Reference ID:</td>
            <td style="padding:6px 0;font-size:14px;font-weight:700;color:#4f46e5;text-align:right;font-family:monospace;">${payload.referenceId}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:14px;color:#64748b;">Portal Password:</td>
            <td style="padding:6px 0;font-size:14px;font-weight:600;color:#0f172a;text-align:right;">${dobText}</td>
          </tr>
        </table>

        <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#475569;">
          You can log in to the Candidate Portal anytime using your <strong>Application Reference ID</strong> and <strong>Date of Birth</strong> as your password to track application status, view interview schedules, and respond to offers.
        </p>

        <!-- CTA Button -->
        <div style="text-align:center;margin:32px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#4f46e5;color:#ffffff;padding:14px 32px;font-size:15px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;box-shadow:0 2px 4px rgba(79,70,229,0.25);">
            Access Candidate Portal →
          </a>
        </div>

        <p style="margin:24px 0 0 0;font-size:13px;line-height:1.5;color:#94a3b8;text-align:center;">
          Direct Link: <a href="${portalUrl}" style="color:#4f46e5;word-break:break-all;">${portalUrl}</a>
        </p>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="background-color:#f8fafc;padding:24px 32px;border-top:1px solid #e2e8f0;text-align:center;">
        <p style="margin:0;font-size:12px;color:#94a3b8;">
          © ${new Date().getFullYear()} OKLUT HRMS. Sent from <a href="mailto:${DEFAULT_SENDER_EMAIL}" style="color:#64748b;text-decoration:none;">${DEFAULT_SENDER_EMAIL}</a>
        </p>
        <p style="margin:4px 0 0 0;font-size:11px;color:#cbd5e1;">
          Please do not reply directly to this automated notification.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

/**
 * Dispatch candidate application confirmation email
 * Stores an audit entry in Supabase and triggers the webhook / mailer
 */
export async function sendCandidateApplicationEmail(payload: CandidateApplicationEmailPayload): Promise<{ success: boolean; message: string }> {
  try {
    const portalUrl = getEffectivePortalUrl(payload.candidatePortalUrl)
    const cleanTo = (payload.candidateEmail || '').trim()
    const cleanName = (payload.candidateName || 'Candidate').trim()
    const normalizedPayload = {
      ...payload,
      candidateEmail: cleanTo,
      candidateName: cleanName,
      candidatePortalUrl: portalUrl,
    }
    const htmlContent = generateCandidateApplicationHtml(normalizedPayload)
    const subject = `Welcome to OKLUT — Application Received & Portal Credentials (${payload.jobTitle})`

    return await dispatchCandidateAlertEmail({
      to: cleanTo,
      subject,
      html: htmlContent,
      refId: payload.referenceId,
      alertType: 'candidate_application',
    })
  } catch (err: any) {
    console.error('sendCandidateApplicationEmail error:', err)
    return {
      success: false,
      message: err?.message || 'Failed to dispatch email',
    }
  }
}

/**
 * Generate standard unique Job Code (e.g. JOB-ENG-4A12)
 */
export {
  generateJobCode,
  generateReferralCode,
  generateJobOpeningBroadcastHtml,
  type JobOpeningBroadcastPayload,
} from './job-broadcast-template'
import {
  generateJobCode,
  generateReferralCode,
  generateJobOpeningBroadcastHtml,
  type JobOpeningBroadcastPayload,
} from './job-broadcast-template'
export interface JobBroadcastRecord {
  id: string
  job_id?: string
  job_title: string
  job_code: string
  referral_code: string
  recipient_count: number
  recipients?: string[]
  status: 'Dispatched' | 'Queued'
  broadcast_at: string
}

const LOCAL_BROADCAST_LOGS_KEY = 'oklut_job_broadcast_logs_v1'

function saveLocalBroadcastLog(entry: JobBroadcastRecord) {
  try {
    if (typeof localStorage === 'undefined') return
    const existingRaw = localStorage.getItem(LOCAL_BROADCAST_LOGS_KEY)
    const list: JobBroadcastRecord[] = existingRaw ? JSON.parse(existingRaw) : []
    const updated = [entry, ...list].slice(0, 50)
    localStorage.setItem(LOCAL_BROADCAST_LOGS_KEY, JSON.stringify(updated))
  } catch {}
}

export async function fetchJobBroadcastHistory(jobId?: string): Promise<JobBroadcastRecord[]> {
  const localList: JobBroadcastRecord[] = (() => {
    try {
      if (typeof localStorage === 'undefined') return []
      const raw = localStorage.getItem(LOCAL_BROADCAST_LOGS_KEY)
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  })()

  const remoteList: JobBroadcastRecord[] = []
  try {
    const { data } = await supabase
      .from('audit_logs')
      .select('id, action, entity_type, details, created_at')
      .eq('action', 'JOB_OPENING_BROADCAST')
      .order('created_at', { ascending: false })
      .limit(50)

    if (Array.isArray(data)) {
      for (const row of data as any[]) {
        const d = row.details || {}
        remoteList.push({
          id: row.id || `bc-${row.created_at}`,
          job_id: d.job_id,
          job_title: d.job_title || 'Job Opening',
          job_code: d.job_code || '',
          referral_code: d.referral_code || '',
          recipient_count: Number(d.recipient_count) || 0,
          recipients: Array.isArray(d.recipients) ? d.recipients : undefined,
          status: d.status === 'Dispatched' ? 'Dispatched' : 'Queued',
          broadcast_at: d.broadcast_at || row.created_at || new Date().toISOString(),
        })
      }
    }
  } catch {}

  const merged = [...localList, ...remoteList]
  const seen = new Set<string>()
  const unique = merged.filter((item) => {
    const key = `${item.job_id || item.job_title}-${item.broadcast_at}`
    if (seen.has(key)) return false
    seen.add(key)
    return !jobId || item.job_id === jobId
  })

  return unique.sort((a, b) => new Date(b.broadcast_at).getTime() - new Date(a.broadcast_at).getTime())
}

/**
 * Broadcast a newly uploaded or created job opening with Job Code and Referral Code
 * to every employee's office email.
 * Offloads to local SMTP automated broadcast engine or queues sequentially into audit_logs.
 */
export async function broadcastJobOpeningToEmployees(
  job: Partial<JobOpening> & { id?: string; title: string },
  departmentName?: string
): Promise<{ success: boolean; count: number; jobCode: string; referralCode: string; message: string; sentAt: string; recipients?: string[] }> {
  const jobCode = generateJobCode(job)
  const referralCode = generateReferralCode(job)
  const sentAt = new Date().toISOString()

  try {
    // 1. Attempt dispatch via local background automation endpoint (instant and sequential)
    try {
      const res = await fetch('/api/broadcast-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job, departmentName }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.success) {
          const finalCount = data.count || 54
          const finalJobCode = data.jobCode || jobCode
          const finalRefCode = data.referralCode || referralCode
          const entry: JobBroadcastRecord = {
            id: `bc-${Date.now()}`,
            job_id: job.id,
            job_title: job.title,
            job_code: finalJobCode,
            referral_code: finalRefCode,
            recipient_count: finalCount,
            status: 'Dispatched',
            broadcast_at: sentAt,
          }
          saveLocalBroadcastLog(entry)
          try {
            await supabase.from('audit_logs').insert({
              action: 'JOB_OPENING_BROADCAST',
              entity_type: 'job_openings',
              details: { ...entry, automated: true },
            })
          } catch {}
          return {
            success: true,
            count: finalCount,
            jobCode: finalJobCode,
            referralCode: finalRefCode,
            message: data.message || `Automated broadcast dispatched to ${finalCount} employees.`,
            sentAt,
          }
        }
      }
    } catch (apiErr) {
      console.warn('[broadcastJobOpening] Local broadcast endpoint note:', apiErr)
    }

    // 2. Fallback: Queue directly into Supabase audit_logs as EMAIL_PENDING
    let lastDate: string | undefined
    let cleanDesc = job.description || ''
    const match = cleanDesc.match(/\[Last Date: (.*?)\]/)
    if (match) {
      lastDate = match[1]
      cleanDesc = cleanDesc.replace(/\[Last Date: .*?\]\n?/, '').trim()
    }

    let employeeList: Array<{ email: string; name: string }> = []
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('id, first_name, last_name, email, status')
        .neq('status', 'Terminated')

      if (!error && Array.isArray(data) && data.length > 0) {
        employeeList = data
          .filter((e) => e.email && e.email.includes('@'))
          .map((e) => ({
            email: e.email.trim(),
            name: `${e.first_name || ''} ${e.last_name || ''}`.trim() || 'Team Member',
          }))
      }
    } catch (dbErr) {
      console.warn('[broadcastJobOpening] Error fetching employees from Supabase:', dbErr)
    }

    if (employeeList.length === 0) {
      employeeList = INITIAL_EMPLOYEES
        .filter((e) => e.email && e.email.includes('@'))
        .map((e) => ({
          email: e.email.trim(),
          name: `${e.first_name || ''} ${e.last_name || ''}`.trim() || 'Team Member',
        }))
    }

    const uniqueMap = new Map<string, string>()
    for (const emp of employeeList) {
      if (!uniqueMap.has(emp.email.toLowerCase())) {
        uniqueMap.set(emp.email.toLowerCase(), emp.name)
      }
    }
    const recipients = Array.from(uniqueMap.entries()).map(([email, name]) => ({ email, name }))

    const hostOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5174'
    const payload: JobOpeningBroadcastPayload = {
      jobId: job.id || 'job-new',
      title: job.title,
      departmentName: departmentName || (job.department as any)?.name || 'Corporate',
      location: job.location || 'Hybrid / Remote',
      openingsCount: job.openings_count || 1,
      employmentType: job.employment_type || 'Full-time',
      description: cleanDesc,
      requirements: job.requirements || undefined,
      jobCode,
      referralCode,
      lastDate,
      careersUrl: `${hostOrigin}/careers`,
      portalUrl: `${hostOrigin}/recruitment`,
    }

    const subject = `🚀 New Job Opening: ${job.title} | Job Code: ${jobCode} | Referral Code: ${referralCode}`

    const pendingItems = recipients.map(({ email, name }) => ({
      action: 'EMAIL_PENDING',
      entity_type: 'job_opening_broadcast',
      entity_id: job.id,
      details: {
        to: email,
        subject,
        html: generateJobOpeningBroadcastHtml(payload, name),
        refId: referralCode,
        jobId: job.id,
        automated: true,
      },
    }))

    // Queue in Supabase audit_logs
    try {
      await supabase.from('audit_logs').insert(pendingItems)
    } catch {}

    const entry: JobBroadcastRecord = {
      id: `bc-${Date.now()}`,
      job_id: job.id,
      job_title: job.title,
      job_code: jobCode,
      referral_code: referralCode,
      recipient_count: recipients.length,
      recipients: recipients.map((r) => r.email),
      status: 'Queued',
      broadcast_at: sentAt,
    }
    saveLocalBroadcastLog(entry)

    // Record broadcast tracking
    try {
      await supabase.from('audit_logs').insert({
        action: 'JOB_OPENING_BROADCAST',
        entity_type: 'job_openings',
        details: {
          job_id: job.id,
          job_title: job.title,
          job_code: jobCode,
          referral_code: referralCode,
          recipient_count: recipients.length,
          recipients: recipients.map((r) => r.email),
          status: 'Queued',
          automated: true,
          broadcast_at: sentAt,
        },
      })
    } catch {}

    return {
      success: true,
      count: recipients.length,
      jobCode,
      referralCode,
      message: `Automated office emails queued for ${recipients.length} employees with Job Code ${jobCode} & Referral Code ${referralCode}.`,
      sentAt,
      recipients: recipients.map((r) => r.email),
    }
  } catch (err: any) {
    console.error('[broadcastJobOpeningToEmployees] Fatal error:', err)
    return {
      success: false,
      count: 0,
      jobCode,
      referralCode,
      message: err?.message || 'Failed to broadcast job opening to employees.',
      sentAt,
    }
  }
}

// ============================================================================
// CANDIDATE PORTAL LIFECYCLE EMAIL ALERTS
// (Shortlisted, Interview Scheduled/Rescheduled, Stage Cleared, Docs Required,
// Offer Released, and Application Rejection)
// ============================================================================

export function getEffectivePortalUrl(customUrl?: string): string {
  if (customUrl && !customUrl.includes('hrm.oklut.com')) return customUrl
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/candidate-portal`
  }
  return DEFAULT_CANDIDATE_PORTAL_URL
}

let candidateMailQueue: Promise<unknown> = Promise.resolve()
const EMAIL_DEDUP_WINDOW_MS = 15_000
const inFlightCandidateEmails = new Map<string, Promise<{ success: boolean; message: string }>>()
const recentCandidateEmails = new Map<string, number>()

function buildCandidateEmailDedupKey(to: string, alertType: string, subject: string): string {
  return `${to.trim().toLowerCase()}|${alertType.trim().toLowerCase()}|${subject.trim().toLowerCase()}`
}

/**
 * Format an ISO or date-like string into a readable local date/time string for emails.
 */
export function formatReadableEmailDate(value?: string | null): string {
  if (!value) return 'To be confirmed'
  const trimmed = value.trim()
  const looksIso = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})/.test(trimmed)
  if (!looksIso) return trimmed
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return trimmed
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export function isFaceToFaceRoundOrMode(mode?: string | null, roundName?: string | null): boolean {
  const m = (mode || '').toLowerCase()
  const r = (roundName || '').toLowerCase()
  return (
    m.includes('face') ||
    m === 'face_to_face' ||
    m.includes('in-person') ||
    r.includes('face') ||
    r.includes('in-person')
  )
}

/**
 * Universal email dispatcher: Serializes requests with a polite cooldown to
 * avoid concurrent SMTP login collisions, trying Supabase Edge Function,
 * then local Vite dev SMTP, then audit_logs fallback queue.
 */
export async function dispatchCandidateAlertEmail(params: {
  to: string
  subject: string
  html: string
  refId?: string
  alertType?: string
}): Promise<{ success: boolean; message: string }> {
  const cleanTo = (params.to || '').trim().replace(/^<|>$/g, '').trim()
  const dedupKey = buildCandidateEmailDedupKey(cleanTo, params.alertType || 'candidate_update', params.subject || '')

  // Deduplicate concurrent calls for the same recipient + stage + subject
  const existingInFlight = inFlightCandidateEmails.get(dedupKey)
  if (existingInFlight) {
    console.log(`[Email Alert] Deduped in-flight duplicate for ${cleanTo} (${params.subject})`)
    return existingInFlight
  }

  // Deduplicate rapid repeat calls within 15 seconds (prevents double-clicks / overlapping handlers)
  const now = Date.now()
  const lastSentAt = recentCandidateEmails.get(dedupKey)
  if (lastSentAt && now - lastSentAt < EMAIL_DEDUP_WINDOW_MS) {
    console.log(`[Email Alert] Deduped recent duplicate (${now - lastSentAt}ms ago) for ${cleanTo} (${params.subject})`)
    return { success: true, message: `Email already dispatched to ${cleanTo}` }
  }

  const runTask = async () => {
    const res = await dispatchCandidateAlertEmailNow(params)
    if (res.success) {
      recentCandidateEmails.set(dedupKey, Date.now())
      // Prune stale dedup entries periodically
      if (recentCandidateEmails.size > 200) {
        const cutoff = Date.now() - EMAIL_DEDUP_WINDOW_MS
        for (const [k, ts] of recentCandidateEmails.entries()) {
          if (ts < cutoff) recentCandidateEmails.delete(k)
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    return res
  }
  const queued = candidateMailQueue
    .catch(() => undefined)
    .then(runTask)
    .finally(() => {
      inFlightCandidateEmails.delete(dedupKey)
    })
  inFlightCandidateEmails.set(dedupKey, queued)
  candidateMailQueue = queued
  return queued
}

async function recordEmailAuditSent(params: {
  alertType: string
  to: string
  subject: string
  refId?: string
  channel: string
  messageId?: string
}) {
  try {
    await supabase.from('audit_logs').insert({
      action: 'EMAIL_SENT',
      entity_type: params.alertType,
      details: {
        to: params.to,
        subject: params.subject,
        refId: params.refId,
        from: DEFAULT_SENDER_EMAIL,
        sent_at: new Date().toISOString(),
        channel: params.channel,
        ...(params.messageId ? { messageId: params.messageId } : {}),
      },
    })
  } catch {}
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

let lastQueueDrainAt = 0
let queueDrainInFlight: Promise<{ success: boolean; message: string }> | null = null

/**
 * Ask the server-side worker to flush any queued (EMAIL_PENDING) emails.
 * Safe to call often: it is throttled and de-duplicated client side.
 */
export async function drainPendingEmails(force = false): Promise<{ success: boolean; message: string }> {
  const now = Date.now()
  if (!force && now - lastQueueDrainAt < 120_000) {
    return { success: true, message: 'drain skipped (recently ran)' }
  }
  if (queueDrainInFlight) return queueDrainInFlight

  lastQueueDrainAt = now
  queueDrainInFlight = (async () => {
    try {
      const { data, error } = await withTimeout(
        supabase.functions.invoke('send-email', { body: { drain: true } }),
        30_000,
        'drainPendingEmails',
      )
      if (error) return { success: false, message: error.message }
      return { success: Boolean(data?.success), message: data?.message ?? 'drain complete' }
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : String(err) }
    } finally {
      queueDrainInFlight = null
    }
  })()

  return queueDrainInFlight
}

async function tryLocalSmtpEndpoint(
  endpoint: string,
  params: { to: string; subject: string; html: string; refId?: string; alertType: string; channel: string }
): Promise<{ success: boolean; message: string } | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20_000)
    let res: Response
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          to: params.to,
          subject: params.subject,
          html: params.html,
          refId: params.refId,
        }),
      })
    } finally {
      clearTimeout(timer)
    }
    if (res.ok) {
      const json = await res.json()
      if (json?.success) {
        console.log(`[Email Alert] Delivered via ${params.channel} (${endpoint}) to ${params.to} (${params.subject})`)
        await recordEmailAuditSent({
          alertType: params.alertType,
          to: params.to,
          subject: params.subject,
          refId: params.refId,
          channel: params.channel,
          messageId: json.messageId,
        })
        return { success: true, message: `Email delivered to ${params.to}` }
      }
    }
  } catch {
    /* fallback */
  }
  return null
}

async function trySupabaseEdgeEmail(params: {
  to: string
  subject: string
  html: string
  refId?: string
  alertType: string
}): Promise<{ success: boolean; message: string } | null> {
  try {
    const { data: edgeData, error: edgeError } = await withTimeout(
      supabase.functions.invoke('send-email', {
        body: {
          to: params.to,
          fromName: DEFAULT_SENDER_NAME,
          subject: params.subject,
          html: params.html,
          refId: params.refId,
        },
      }),
      30_000,
      'send-email edge function',
    )
    const sent = Boolean(edgeData?.success ?? edgeData?.result?.success)
    if (edgeError) {
      console.error('[Email Alert] Supabase Edge Function error:', edgeError)
    } else if (sent) {
      console.log(`[Email Alert] Successfully sent via Supabase Edge Function to ${params.to} (${params.subject})`)
      await recordEmailAuditSent({
        alertType: params.alertType,
        to: params.to,
        subject: params.subject,
        refId: params.refId,
        channel: 'supabase-edge-function',
      })
      return { success: true, message: `Email delivered to ${params.to}` }
    } else {
      console.warn('[Email Alert] Edge function returned unsuccessful payload:', edgeData)
    }
  } catch (err) {
    console.error('[Email Alert] Edge function invocation exception:', err)
  }
  return null
}

async function dispatchCandidateAlertEmailNow({
  to,
  subject,
  html,
  refId,
  alertType = 'candidate_update',
}: {
  to: string
  subject: string
  html: string
  refId?: string
  alertType?: string
}): Promise<{ success: boolean; message: string }> {
  const cleanTo = (to || '').trim().replace(/^<|>$/g, '').trim()
  if (!cleanTo || !cleanTo.includes('@')) {
    return { success: false, message: 'Invalid recipient email' }
  }

  const isLocalHost =
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1'].includes((window.location?.hostname || '').toLowerCase())

  // The Supabase Edge Function is the single primary sender. It works from the
  // static production site (GitHub Pages) where the Vite /api routes do not exist.
  // A hard timeout guarantees the UI never hangs on a slow or dead endpoint.
  const edgeResult = await trySupabaseEdgeEmail({
    to: cleanTo,
    subject,
    html,
    refId,
    alertType,
  })
  if (edgeResult) return edgeResult

  // Only the local Vite dev server exposes /api/send-email; never call it from a
  // remote (production) origin, where it would just wait on a nonexistent route.
  if (isLocalHost) {
    const localResult = await tryLocalSmtpEndpoint('/api/send-email', {
      to: cleanTo,
      subject,
      html,
      refId,
      alertType,
      channel: 'vite-local-smtp',
    })
    if (localResult) return localResult
  }

  // Persist to the retry queue. The edge function's `drain` mode (invoked
  // periodically by the app and by a scheduled GitHub Action) will retry it.
  try {
    await supabase.from('audit_logs').insert({
      action: 'EMAIL_PENDING',
      entity_type: alertType,
      details: {
        to: cleanTo,
        subject,
        html,
        refId,
        from: DEFAULT_SENDER_EMAIL,
        sent_at: new Date().toISOString(),
        retry_count: 0,
      },
    })
    void drainPendingEmails()
  } catch {
    /* queue write is best-effort */
  }

  return { success: false, message: `Email delivery failed; queued for retry (${cleanTo})` }
}

// ---------------------------------------------------------------------------
// 1. Candidate Status Alert (Shortlisted, Stage Advancement, Rejected, Hired)
// ---------------------------------------------------------------------------

export interface CandidateStatusAlertPayload {
  candidateName: string
  candidateEmail: string
  jobTitle: string
  referenceId?: string
  dateOfBirth?: string
  status: string
  feedback?: string
  reason?: string
  portalUrl?: string
}

function isShortlistedStatus(status?: string | null): boolean {
  const norm = (status || '').trim().toLowerCase()
  return norm.includes('shortlist') || norm === 'pass' || norm.startsWith('pass (')
}

export function generateCandidateStatusAlertHtml(payload: CandidateStatusAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  const normStatus = (payload.status || '').toLowerCase()
  const isShortlisted = isShortlistedStatus(payload.status)
  const isRejected = normStatus.includes('reject') || normStatus.includes('failed')
  const isHired = normStatus.includes('hire')

  const headerGradient = isShortlisted
    ? 'linear-gradient(135deg, #4338ca 0%, #312e81 100%)'
    : isRejected
      ? 'linear-gradient(135deg, #475569 0%, #334155 100%)'
      : isHired
        ? 'linear-gradient(135deg, #059669 0%, #047857 100%)'
        : 'linear-gradient(135deg, #4f46e5 0%, #3730a3 100%)'

  const badgeText = isShortlisted
    ? '🎉 Profile Shortlisted'
    : isRejected
      ? 'Application Update'
      : isHired
        ? 'Welcome to OKLUT 🎉'
        : `Stage Updated: ${payload.status}`

  const dobText = payload.dateOfBirth
    ? `${payload.dateOfBirth} (YYYY-MM-DD)`
    : 'Your Date of Birth (as registered)'

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${payload.status} — ${payload.jobTitle}</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:${headerGradient};padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          ${badgeText}
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">OKLUT Recruitment</h1>
        <p style="margin:4px 0 0 0;color:#e0e7ff;font-size:14px;">Role: ${payload.jobTitle}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>

        ${isShortlisted ? `
          <div style="background-color:#eff6ff;border-left:4px solid #3b82f6;padding:16px;border-radius:6px;margin:20px 0;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#1e40af;font-weight:600;">
              Congratulations! Your profile has been shortlisted for the <strong>${payload.jobTitle}</strong> position.
            </p>
            <p style="margin:8px 0 0 0;font-size:13px;color:#1e3a8a;">
              Our talent team evaluated your application and shortlisted your candidacy for the evaluation rounds. You can now access your Candidate Portal to schedule your interview slot or participate in the screening assessment.
            </p>
          </div>
        ` : isRejected ? `
          <div style="background-color:#f8fafc;border-left:4px solid #94a3b8;padding:16px;border-radius:6px;margin:20px 0;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">
              Thank you for taking the time to interview and consider opportunities with <strong>OKLUT</strong> for the <strong>${payload.jobTitle}</strong> role.
            </p>
            <p style="margin:10px 0 0 0;font-size:13px;line-height:1.6;color:#475569;">
              After careful evaluation of all candidates, we regret to inform you that we will not be proceeding with your application at this stage. ${payload.reason ? `<em>Feedback note: ${payload.reason}</em>` : ''}
            </p>
            <p style="margin:10px 0 0 0;font-size:13px;line-height:1.6;color:#475569;">
              We were impressed with your background and appreciate the effort you dedicated to our selection process. We will maintain your profile in our talent network for future openings that match your skills.
            </p>
          </div>
        ` : isHired ? `
          <div style="background-color:#ecfdf5;border-left:4px solid #10b981;padding:16px;border-radius:6px;margin:20px 0;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#065f46;font-weight:600;">
              Congratulations! Your offer for the <strong>${payload.jobTitle}</strong> position at <strong>OKLUT</strong> has been confirmed and your status is now <strong>Hired</strong>.
            </p>
            <p style="margin:8px 0 0 0;font-size:13px;color:#047857;">
              Our HR &amp; Onboarding team will reach out with your joining schedule and onboarding instructions. You can also view your details in the Candidate Portal.
            </p>
          </div>
        ` : `
          <div style="background-color:#f1f5f9;border-left:4px solid #6366f1;padding:16px;border-radius:6px;margin:20px 0;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#312e81;font-weight:600;">
              Your application status has been updated to: <strong>${payload.status}</strong>
            </p>
            ${payload.reason || payload.feedback ? `
            <p style="margin:8px 0 0 0;font-size:13px;line-height:1.6;color:#334155;">
              ${payload.reason || payload.feedback}
            </p>` : ''}
            <p style="margin:8px 0 0 0;font-size:13px;color:#4338ca;">
              Please log in to your Candidate Portal to review the updated status and next steps.
            </p>
          </div>
        `}

        ${!isRejected ? `
        <!-- Credentials Box -->
        <table width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border-radius:8px;padding:18px;margin:20px 0;border:1px solid #e2e8f0;">
          <tr>
            <td style="padding:4px 0;font-size:13px;color:#64748b;">Candidate Reference ID:</td>
            <td style="padding:4px 0;font-size:13px;font-weight:700;color:#4338ca;text-align:right;font-family:monospace;">${payload.referenceId || 'N/A'}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;font-size:13px;color:#64748b;">Portal Password:</td>
            <td style="padding:4px 0;font-size:13px;font-weight:600;color:#0f172a;text-align:right;">${dobText}</td>
          </tr>
        </table>

        <!-- CTA -->
        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#4f46e5;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;box-shadow:0 2px 4px rgba(79,70,229,0.2);">
            Open Candidate Portal →
          </a>
        </div>
        ` : ''}

        <p style="margin:24px 0 0 0;font-size:13px;color:#94a3b8;line-height:1.5;">
          Direct Portal URL: <a href="${portalUrl}" style="color:#6366f1;">${portalUrl}</a>
        </p>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendCandidateStatusAlertEmail(payload: CandidateStatusAlertPayload) {
  const normStatus = (payload.status || '').toLowerCase()
  const isShortlisted = isShortlistedStatus(payload.status)
  const isRejected = normStatus.includes('reject') || normStatus.includes('failed')

  const subject = isShortlisted
    ? `OKLUT Recruitment - Profile Shortlisted for ${payload.jobTitle}`
    : isRejected
      ? `OKLUT Recruitment - Application Update for ${payload.jobTitle}`
      : `OKLUT Recruitment - Status Update: ${payload.status} (${payload.jobTitle})`

  const html = generateCandidateStatusAlertHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: `candidate_status_${normStatus.replace(/\s+/g, '_')}`,
  })
}

// ---------------------------------------------------------------------------
// 2. Interview Scheduled Alert Email
// ---------------------------------------------------------------------------

export interface InterviewScheduledAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  dateOfBirth?: string
  jobTitle: string
  roundName: string
  scheduledAt: string
  mode?: string
  meetingLink?: string
  interviewerName?: string
  directDocs?: boolean
  portalUrl?: string
}

export function generateInterviewScheduledHtml(payload: InterviewScheduledAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  const isF2f = isFaceToFaceRoundOrMode(payload.mode, payload.roundName)
  const formattedSchedule = formatReadableEmailDate(payload.scheduledAt)
  const isHttpVenue = Boolean(payload.meetingLink && /^https?:\/\//i.test(payload.meetingLink.trim()))
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Interview Scheduled — ${payload.roundName}</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #4f46e5 0%, #312e81 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          📅 Interview Confirmed
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">${payload.roundName}</h1>
        <p style="margin:4px 0 0 0;color:#e0e7ff;font-size:14px;">Role: ${payload.jobTitle}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          Your ${isF2f ? 'Face-to-Face interview' : 'interview'} for the <strong>${payload.jobTitle}</strong> position has been scheduled. Below are your appointment details:
        </p>

        <!-- Interview Details Card -->
        <table width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid #4f46e5;">
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#64748b;">Round:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:700;color:#0f172a;text-align:right;">${payload.roundName}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#64748b;">Scheduled Date &amp; Time:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:700;color:#4338ca;text-align:right;">${formattedSchedule}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#64748b;">Interview Mode:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#0f172a;text-align:right;text-transform:capitalize;">${isF2f ? (payload.directDocs ? 'Face-to-Face / In-Person (Direct Docs Track)' : 'Face-to-Face / In-Person') : payload.mode || 'Online Video'}</td>
          </tr>
          ${payload.interviewerName ? `
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#64748b;">Interviewer / Venue Host:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#0f172a;text-align:right;">${payload.interviewerName}</td>
          </tr>` : ''}
          ${payload.meetingLink ? `
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#64748b;">${isF2f ? 'Office Location / Venue Address:' : 'Video Meeting Link:'}</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#2563eb;text-align:right;word-break:break-word;">
              ${isF2f && !isHttpVenue ? `<span style="color:#0f172a;">${payload.meetingLink}</span>` : `<a href="${payload.meetingLink.startsWith('http') ? payload.meetingLink : `https://${payload.meetingLink}`}" style="color:#2563eb;">${isF2f ? payload.meetingLink : 'Join Meeting'}</a>`}
            </td>
          </tr>` : ''}
        </table>

        <p style="margin:20px 0;font-size:13px;color:#475569;line-height:1.6;">
          ${isF2f
            ? payload.directDocs
              ? 'For this <strong>Face-to-Face Interview</strong>, online evaluation rounds are waived. Please log in to your Candidate Portal to upload your pre-offer verification documents directly, and report to the office venue at your scheduled slot.'
              : 'Please arrive at the office venue listed above <strong>10–15 minutes prior</strong> to your scheduled time with a valid photo ID and a copy of your resume. Once your Face-to-Face interview is cleared, document collection will open in your Candidate Portal.'
            : 'Please join the meeting 5 minutes prior to the scheduled time. Ensure a quiet environment and stable internet connection. You can also view this interview and manage slots directly in your Candidate Portal.'
          }
        </p>

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#4f46e5;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;box-shadow:0 2px 4px rgba(79,70,229,0.2);">
            View Interview in Candidate Portal →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendInterviewScheduledAlertEmail(payload: InterviewScheduledAlertPayload) {
  const subject = `OKLUT Interview Scheduled - ${payload.roundName} (${payload.jobTitle})`
  const html = generateInterviewScheduledHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'interview_scheduled',
  })
}

// ---------------------------------------------------------------------------
// 3. Interview Rescheduled Alert Email
// ---------------------------------------------------------------------------

export interface InterviewRescheduledAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  jobTitle: string
  roundName: string
  scheduledAt: string
  mode?: string
  meetingLink?: string
  rescheduleReason?: string
  adminNote?: string
  isCandidateRequest?: boolean
  portalUrl?: string
}

export function generateInterviewRescheduledHtml(payload: InterviewRescheduledAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  const isF2f = isFaceToFaceRoundOrMode(payload.mode, payload.roundName)
  const isCandRequest = payload.isCandidateRequest ?? Boolean(payload.rescheduleReason)
  const formattedSchedule = formatReadableEmailDate(payload.scheduledAt)
  const isHttpVenue = Boolean(payload.meetingLink && /^https?:\/\//i.test(payload.meetingLink.trim()))
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Interview Rescheduled — ${payload.roundName}</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #d97706 0%, #b45309 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          ${isCandRequest ? '🔄 Reschedule Approved' : '📅 Schedule Updated'}
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">${payload.roundName} Rescheduled</h1>
        <p style="margin:4px 0 0 0;color:#fef3c7;font-size:14px;">Role: ${payload.jobTitle}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          ${isCandRequest
            ? `Your request to reschedule the <strong>${payload.roundName}</strong> interview has been approved. Your updated interview schedule is confirmed below:`
            : `Your <strong>${payload.roundName}</strong> interview schedule has been updated by our hiring team. Please review the confirmed details below:`
          }
        </p>

        <table width="100%" cellspacing="0" cellpadding="0" style="background-color:#fffbeb;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid #f59e0b;">
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#92400e;">Updated Date &amp; Time:</td>
            <td style="padding:6px 0;font-size:14px;font-weight:700;color:#78350f;text-align:right;">${formattedSchedule}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#92400e;">Interview Mode:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#78350f;text-align:right;text-transform:capitalize;">${isF2f ? 'Face-to-Face / In-Person' : payload.mode || 'Online Video'}</td>
          </tr>
          ${payload.adminNote ? `
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#92400e;">HR / Admin Note:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#78350f;text-align:right;">${payload.adminNote}</td>
          </tr>` : ''}
          ${payload.meetingLink ? `
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#92400e;">${isF2f ? 'Office Location / Venue Address:' : 'Video Meeting Link:'}</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#2563eb;text-align:right;word-break:break-word;">
              ${isF2f && !isHttpVenue
                ? `<span style="color:#78350f;">${payload.meetingLink}</span>`
                : `<a href="${payload.meetingLink.startsWith('http') ? payload.meetingLink : `https://${payload.meetingLink}`}" style="color:#2563eb;">${isF2f ? payload.meetingLink : 'Join Video Call'}</a>`}
            </td>
          </tr>` : ''}
        </table>

        ${isF2f ? `
        <p style="margin:16px 0;font-size:13px;color:#475569;line-height:1.6;">
          Please plan to arrive at the venue <strong>10–15 minutes early</strong> with a valid photo ID and a copy of your resume.
        </p>` : ''}

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#d97706;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;">
            View Updated Schedule in Portal →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendInterviewRescheduledAlertEmail(payload: InterviewRescheduledAlertPayload) {
  const subject = `🔄 Interview Rescheduled: ${payload.roundName} (${payload.jobTitle}) — OKLUT`
  const html = generateInterviewRescheduledHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'interview_rescheduled',
  })
}

// ---------------------------------------------------------------------------
// 4. Round Cleared Alert Email
// ---------------------------------------------------------------------------

export interface RoundClearedAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  jobTitle: string
  roundName: string
  score?: number | string
  feedback?: string
  nextStep?: string
  portalUrl?: string
}

export function generateRoundClearedHtml(payload: RoundClearedAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Stage Cleared — ${payload.roundName}</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #059669 0%, #047857 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          🏆 Stage Cleared Successfully
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">Congratulations, ${payload.candidateName}!</h1>
        <p style="margin:4px 0 0 0;color:#d1fae5;font-size:14px;">You have qualified ${payload.roundName}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          We are pleased to inform you that you have successfully cleared the <strong>${payload.roundName}</strong> round for the <strong>${payload.jobTitle}</strong> position at OKLUT!
        </p>

        ${payload.feedback ? `
        <div style="background-color:#ecfdf5;border-radius:8px;padding:16px;margin:20px 0;border:1px solid #a7f3d0;">
          <strong style="font-size:13px;color:#065f46;">Evaluator Feedback &amp; Score:</strong>
          <p style="margin:6px 0 0 0;font-size:13px;color:#047857;line-height:1.6;">${payload.feedback}</p>
        </div>` : ''}

        <p style="margin:20px 0;font-size:14px;color:#475569;line-height:1.6;">
          ${payload.nextStep || 'Please check your Candidate Portal for the next stage requirements and slot availability.'}
        </p>

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#059669;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;">
            Open Candidate Portal →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendRoundClearedAlertEmail(payload: RoundClearedAlertPayload) {
  const subject = `🏆 Stage Cleared: You passed ${payload.roundName} (${payload.jobTitle}) — OKLUT`
  const html = generateRoundClearedHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'round_cleared',
  })
}

// ---------------------------------------------------------------------------
// 5. Verification Softcopies Required Email Alert
// ---------------------------------------------------------------------------

export interface DocsRequiredAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  jobTitle: string
  portalUrl?: string
}

export function generateDocsRequiredHtml(payload: DocsRequiredAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Action Required: Upload Verification Documents</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #6366f1 0%, #4338ca 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          Pre-Offer Verification
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">Upload Verification Softcopies</h1>
        <p style="margin:4px 0 0 0;color:#e0e7ff;font-size:14px;">Role: ${payload.jobTitle}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          Congratulations on clearing your interview rounds for the <strong>${payload.jobTitle}</strong> position at OKLUT! Your profile has officially advanced to the <strong>Document Collection</strong> stage.
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          As per standard onboarding procedure, please upload softcopies of the following verification documents directly through your Candidate Portal:
        </p>

        <ul style="font-size:13px;line-height:1.8;color:#334155;background:#f8fafc;padding:16px 32px;border-radius:8px;border:1px solid #e2e8f0;">
          <li><strong>Government Photo ID Proof</strong> (Aadhaar / Passport / Driving License)</li>
          <li><strong>PAN Card</strong></li>
          <li><strong>Highest Educational Degree / Certificates / Marksheets</strong></li>
          <li><strong>Experience / Relieving Letter</strong> (for experienced candidates)</li>
          <li><strong>Recent Payslips / Bank Statement (3 Months)</strong> (for experienced candidates)</li>
          <li><strong>Recent Passport-Size Photograph</strong></li>
        </ul>

        <p style="margin:20px 0;font-size:13px;color:#64748b;line-height:1.6;">
          Once your softcopies are submitted, our HR team will review and release your Official Employment Offer Letter directly in the portal.
        </p>

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#4f46e5;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;">
            Upload Documents Now →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendDocsRequiredAlertEmail(payload: DocsRequiredAlertPayload) {
  const subject = `OKLUT Recruitment - Document Verification for ${payload.jobTitle}`
  const html = generateDocsRequiredHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'docs_required',
  })
}

// ---------------------------------------------------------------------------
// 5b. Verification Documents Approved Email Alert
// ---------------------------------------------------------------------------

export interface DocsApprovedAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  jobTitle: string
  portalUrl?: string
}

export function generateDocsApprovedHtml(payload: DocsApprovedAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Documents Verified & Approved — OKLUT</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #10b981 0%, #047857 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          ✓ Documentation Verified
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:22px;font-weight:700;">Documents Approved</h1>
        <p style="margin:4px 0 0 0;color:#d1fae5;font-size:14px;">Role: ${payload.jobTitle}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          We are pleased to inform you that your submitted verification documents for the <strong>${payload.jobTitle}</strong> position have been reviewed and successfully approved by our HR team!
        </p>
        <div style="background-color:#ecfdf5;border-radius:8px;padding:16px;margin:20px 0;border:1px solid #a7f3d0;">
          <p style="margin:0;font-size:13px;color:#065f46;line-height:1.6;">
            <strong>Next Step:</strong> Your official offer letter is now being finalized. Please visit your Candidate Portal to review and accept the offer once generated.
          </p>
        </div>

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#10b981;color:#ffffff;padding:12px 28px;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;display:inline-block;">
            Visit Candidate Portal →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Automated notification from OKLUT HRMS
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendDocsApprovedAlertEmail(payload: DocsApprovedAlertPayload) {
  const subject = `OKLUT Recruitment - Documents Approved for ${payload.jobTitle}`
  const html = generateDocsApprovedHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'docs_approved',
  })
}

// ---------------------------------------------------------------------------
// 6. Offer Letter Released Alert Email
// ---------------------------------------------------------------------------

export interface OfferReleasedAlertPayload {
  candidateName: string
  candidateEmail: string
  referenceId?: string
  jobTitle: string
  salaryOffered?: number | string
  joiningDate?: string
  serviceBondYears?: number | null
  releasedBy?: string
  portalUrl?: string
}

export function generateOfferLetterReleasedHtml(payload: OfferReleasedAlertPayload): string {
  const portalUrl = getEffectivePortalUrl(payload.portalUrl)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Official Offer Letter Released — ${payload.jobTitle}</title></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f8fafc;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:30px auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
    <tr>
      <td style="background:linear-gradient(135deg, #059669 0%, #065f46 100%);padding:36px 32px;text-align:center;">
        <span style="display:inline-block;padding:5px 12px;background:rgba(255,255,255,0.2);border-radius:9999px;font-size:12px;font-weight:700;color:#ffffff;margin-bottom:8px;">
          🌟 Official Employment Offer
        </span>
        <h1 style="margin:8px 0 0 0;color:#ffffff;font-size:24px;font-weight:800;">Offer Letter Released!</h1>
        <p style="margin:4px 0 0 0;color:#d1fae5;font-size:14px;">Role: ${payload.jobTitle} at OKLUT Inc.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:36px 32px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
          Dear <strong>${payload.candidateName}</strong>,
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          We are delighted to formally extend our Offer of Employment for the position of <strong>${payload.jobTitle}</strong> at <strong>OKLUT Inc.</strong>!
        </p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
          Your verification softcopies have been verified and approved by our HR team. Your official appointment letter is now available for review and formal acceptance in the Candidate Portal.
        </p>

        <table width="100%" cellspacing="0" cellpadding="0" style="background-color:#ecfdf5;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid #10b981;">
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#065f46;">Annual Compensation (CTC):</td>
            <td style="padding:6px 0;font-size:14px;font-weight:700;color:#047857;text-align:right;">
              ${payload.salaryOffered ? `₹${Number(payload.salaryOffered).toLocaleString('en-IN')}` : 'As Mutually Discussed'}
            </td>
          </tr>
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#065f46;">Tentative Joining Date:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#064e3b;text-align:right;">${payload.joiningDate || 'Immediate / To be confirmed'}</td>
          </tr>
          ${payload.serviceBondYears ? `
          <tr>
            <td style="padding:6px 0;font-size:13px;color:#065f46;">Service Commitment:</td>
            <td style="padding:6px 0;font-size:13px;font-weight:600;color:#064e3b;text-align:right;">${payload.serviceBondYears} Year(s)</td>
          </tr>` : ''}
        </table>

        <div style="text-align:center;margin:30px 0;">
          <a href="${portalUrl}" target="_blank" style="background-color:#059669;color:#ffffff;padding:14px 32px;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;display:inline-block;box-shadow:0 2px 4px rgba(5,150,105,0.25);">
            Review &amp; Accept Offer Letter →
          </a>
        </div>

        <p style="margin:20px 0 0 0;font-size:13px;color:#64748b;line-height:1.6;text-align:center;">
          You can download your printable Offer Letter PDF and submit your formal acceptance directly through the portal.
        </p>
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} OKLUT Inc. &bull; Human Resources Department
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendOfferLetterReleasedAlertEmail(payload: OfferReleasedAlertPayload) {
  const subject = `OKLUT - Official Offer Letter Released for ${payload.jobTitle}`
  const html = generateOfferLetterReleasedHtml(payload)
  return dispatchCandidateAlertEmail({
    to: payload.candidateEmail,
    subject,
    html,
    refId: payload.referenceId,
    alertType: 'offer_released',
  })
}
