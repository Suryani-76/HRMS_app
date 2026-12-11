import { supabase } from '@/lib/supabase'

export const ADMIN_CREDENTIALS = {
  email: 'hr@oklut.in',
  password: 'HRMS@4751',
  role: 'Admin',
  roleId: '00000000-0000-4000-8000-0000000000a1',
  employeeCode: 'OKL-ADM-002',
  firstName: 'HR',
  lastName: 'Admin',
  departmentId: '00000000-0000-4000-8000-0000000000d2',
}

let syncPromise: Promise<void> | null = null

/**
 * Lightweight fallback helper called only when hr@oklut.in logs in and primary auth fails.
 * Ensures hr@oklut.in exists in public.users and public.employees without running
 * bulk table scans, batch user upserts, or repeated auth.signUp calls.
 */
export async function syncAdminToSupabase(): Promise<{
  success: boolean
  authCreated: boolean
  dbCreated: boolean
  message?: string
}> {
  try {
    const email = ADMIN_CREDENTIALS.email
    let dbCreated = false

    // 1. Fetch existing user by email to get their assigned auth_id or fallback UUID
    const { data: existingUser } = await supabase
      .from('users')
      .select('id, auth_id')
      .eq('email', email)
      .maybeSingle()

    const targetUserId =
      existingUser?.auth_id ||
      existingUser?.id ||
      '00000000-0000-0000-0000-000000000002'

    // 2. Upsert into public.users table with Admin role
    const { error: userError } = await supabase.from('users').upsert(
      {
        id: targetUserId,
        auth_id: targetUserId,
        email,
        role_id: ADMIN_CREDENTIALS.roleId,
        status: 'Active',
        employee_id: targetUserId,
      },
      { onConflict: 'id' }
    )

    // 3. Upsert into public.employees table
    const { error: empError } = await supabase.from('employees').upsert(
      {
        id: targetUserId,
        user_id: targetUserId,
        employee_code: ADMIN_CREDENTIALS.employeeCode,
        first_name: ADMIN_CREDENTIALS.firstName,
        last_name: ADMIN_CREDENTIALS.lastName,
        email,
        phone: '+91 98450 00002',
        gender: 'Other',
        status: 'Active',
        joining_date: '2024-01-01',
        employment_type: 'Full-time',
        branch: 'HQ',
        department_id: ADMIN_CREDENTIALS.departmentId,
      },
      { onConflict: 'id' }
    )

    if (!userError && !empError) {
      dbCreated = true
    }

    return {
      success: true,
      authCreated: false,
      dbCreated,
      message: 'Admin database profile verified.',
    }
  } catch (err: any) {
    console.warn('syncAdminToSupabase error:', err)
    return {
      success: false,
      authCreated: false,
      dbCreated: false,
      message: err?.message || 'Sync failed',
    }
  }
}

/**
 * Synchronizes local cached storage data (Complaints, Parking Passes, Service Requests,
 * Employee Bank Details, Performance Assessments) into Supabase public tables.
 */
export async function syncLocalDataToSupabase(): Promise<{
  complaintsSynced: number
  parkingSynced: number
  serviceRequestsSynced: number
  bankDetailsSynced: number
  assessmentsSynced: number
}> {
  const result = {
    complaintsSynced: 0,
    parkingSynced: 0,
    serviceRequestsSynced: 0,
    bankDetailsSynced: 0,
    assessmentsSynced: 0,
  }

  if (typeof window === 'undefined' || !window.localStorage) {
    return result
  }

  // 1. Complaints Sync
  try {
    const rawComplaints = localStorage.getItem('oklut_hrms_complaints')
    if (rawComplaints) {
      const parsed = JSON.parse(rawComplaints)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const payload = parsed.map((c: any) => ({
          id: c.id,
          ticket_number: c.ticket_number,
          employee_id: c.employee_id || null,
          employee_name: c.employee_name || 'Staff Member',
          employee_code: c.employee_code || null,
          employee_email: c.employee_email || null,
          department: typeof c.department === 'string' ? c.department : (c.department?.name || null),
          is_anonymous: Boolean(c.is_anonymous),
          category: c.category || 'General Issue',
          custom_subject: c.custom_subject || null,
          description: c.description || '',
          word_count: Number(c.word_count) || 0,
          priority: c.priority || 'medium',
          status: c.status || 'pending',
          resolution_note: c.resolution_note || null,
          resolved_by: c.resolved_by || null,
          resolved_at: c.resolved_at || null,
          created_at: c.created_at || new Date().toISOString(),
          updated_at: c.updated_at || new Date().toISOString(),
        }))
        const { error } = await supabase.from('complaints').upsert(payload, { onConflict: 'id' })
        if (!error) result.complaintsSynced = payload.length
      }
    }
  } catch (err) {
    console.warn('Complaints local sync note:', err)
  }

  // 2. Parking Passes Sync
  try {
    const rawParking = localStorage.getItem('oklut_db_parking_passes')
    if (rawParking) {
      const parsed = JSON.parse(rawParking)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const payload = parsed.map((p: any) => ({
          id: p.id,
          employee_id: p.employee_id,
          employee_code: p.employee_code,
          employee_name: p.employee_name,
          employee_email: p.employee_email,
          vehicle_type: p.vehicle_type || '2-Wheeler',
          vehicle_number: p.vehicle_number,
          vehicle_model: p.vehicle_model || null,
          license_number: p.license_number || null,
          emergency_phone: p.emergency_phone || null,
          status: p.status || 'Pending',
          allocated_sector: p.allocated_sector || null,
          allocated_slot: p.allocated_slot || null,
          rejection_reason: p.rejection_reason || null,
          approved_by: p.approved_by || null,
          approved_at: p.approved_at || null,
          qr_code_data: p.qr_code_data || null,
          qr_code_image: p.qr_code_image || null,
          is_checked_in: Boolean(p.is_checked_in),
          last_check_in: p.last_check_in || null,
          last_check_out: p.last_check_out || null,
          created_at: p.created_at || new Date().toISOString(),
          updated_at: p.updated_at || new Date().toISOString(),
        }))
        const { error } = await supabase.from('parking_passes').upsert(payload, { onConflict: 'id' })
        if (!error) result.parkingSynced = payload.length
      }
    }
  } catch (err) {
    console.warn('Parking local sync note:', err)
  }

  // 3. Service Requests Sync
  try {
    const rawSR = localStorage.getItem('oklut_hrms_service_requests')
    if (rawSR) {
      const parsed = JSON.parse(rawSR)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const payload = parsed.map((sr: any) => ({
          id: sr.id,
          ticket_number: sr.ticket_number,
          employee_id: sr.employee_id,
          employee_name: sr.employee_name,
          employee_code: sr.employee_code || null,
          employee_email: sr.employee_email || null,
          department: sr.department || null,
          category: sr.category,
          priority: sr.priority || 'medium',
          subject: sr.subject,
          description: sr.description,
          attachments: Array.isArray(sr.attachments) ? sr.attachments : [],
          status: sr.status || 'pending',
          action_notes: sr.action_notes || null,
          action_by_name: sr.action_by_name || null,
          action_by_email: sr.action_by_email || null,
          action_at: sr.action_at || null,
          action_attachments: Array.isArray(sr.action_attachments) ? sr.action_attachments : [],
          created_at: sr.created_at || new Date().toISOString(),
          updated_at: sr.updated_at || new Date().toISOString(),
        }))
        const { error } = await supabase.from('service_requests').upsert(payload, { onConflict: 'id' })
        if (!error) result.serviceRequestsSynced = payload.length
      }
    }
  } catch (err) {
    console.warn('Service requests local sync note:', err)
  }

  // 4. Employee Bank Details Sync
  try {
    const rawBank = localStorage.getItem('oklut_db_employee_bank_details')
    if (rawBank) {
      const parsed = JSON.parse(rawBank)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const payload = parsed.map((b: any) => ({
          id: b.id,
          employee_id: b.employee_id,
          employee_code: b.employee_code || null,
          employee_name: b.employee_name || null,
          employee_email: b.employee_email || null,
          phone: b.phone || null,
          department: b.department || null,
          designation: b.designation || null,
          bank_name: b.bank_name,
          account_holder_name: b.account_holder_name,
          account_number: b.account_number,
          ifsc_code: b.ifsc_code,
          branch_name: b.branch_name || null,
          account_type: b.account_type || 'Salary',
          upi_id: b.upi_id || null,
          pan_number: b.pan_number || null,
          document_proof_name: b.document_proof_name || null,
          document_proof_type: b.document_proof_type || null,
          document_proof_data: b.document_proof_data || null,
          status: b.status || 'pending',
          verified_by: b.verified_by || null,
          verified_at: b.verified_at || null,
          rejection_reason: b.rejection_reason || null,
          admin_note: b.admin_note || null,
          submitted_at: b.submitted_at || new Date().toISOString(),
          updated_at: b.updated_at || new Date().toISOString(),
        }))
        const { error } = await supabase.from('employee_bank_details').upsert(payload, { onConflict: 'id' })
        if (!error) result.bankDetailsSynced = payload.length
      }
    }
  } catch (err) {
    console.warn('Bank details local sync note:', err)
  }

  // 5. Performance Assessments Sync
  try {
    const rawAssessments =
      localStorage.getItem('hrms_performance_assessments_v1') ||
      localStorage.getItem('oklut_perf_assessments')
    if (rawAssessments) {
      const parsed = JSON.parse(rawAssessments)
      const list = Array.isArray(parsed) ? parsed : Object.values(parsed)
      if (list.length > 0) {
        const payload = list.map((a: any) => ({
          id: a.id,
          employee_id: a.employeeId || a.employee_id,
          employee_name: a.employeeName || a.employee_name || 'Employee',
          employee_code: a.employeeCode || a.employee_code || null,
          role: a.role || null,
          department: a.department || null,
          track: a.track || 'IT',
          review_period: a.reviewPeriod || a.review_period || 'Q4 2026',
          status: a.status || 'draft',
          items: Array.isArray(a.items) ? a.items : [],
          total_goals_reached: Number(a.totalGoalsReached ?? a.total_goals_reached) || 0,
          total_goals_count: Number(a.totalGoalsCount ?? a.total_goals_count) || 14,
          overall_score: a.overallScore ?? a.overall_score ?? null,
          overall_percentage: a.overallPercentage ?? a.overall_percentage ?? null,
          performance_band: a.performanceBand || a.performance_band || null,
          reviewer_id: a.reviewerId || a.reviewer_id || null,
          reviewer_name: a.reviewerName || a.reviewer_name || null,
          reviewer_feedback: a.reviewerFeedback || a.reviewer_feedback || null,
          submitted_at: a.submittedAt || a.submitted_at || null,
          reviewed_at: a.reviewedAt || a.reviewed_at || null,
          created_at: a.createdAt || a.created_at || new Date().toISOString(),
          updated_at: a.updatedAt || a.updated_at || new Date().toISOString(),
        }))
        const { error } = await supabase
          .from('employee_assessments')
          .upsert(payload, { onConflict: 'employee_id,review_period' })
        if (!error) result.assessmentsSynced = payload.length
      }
    }
  } catch (err) {
    console.warn('Performance assessments local sync note:', err)
  }

  return result
}

/**
 * Disabled automatic 38-table COUNT(*) full-table scans to prevent saturating
 * Supabase Postgres connections and Disk I/O on page load.
 */
export async function verifyAllDatabaseTables(): Promise<
  Record<string, { status: 'ok' | 'error'; rows?: number; message?: string }>
> {
  return {}
}

/**
 * Disabled automatic startup sync to prevent saturating Supabase connections on page load.
 */
export function triggerAdminSync() {
  if (!syncPromise) {
    syncPromise = Promise.resolve()
  }
  return syncPromise
}

