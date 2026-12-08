// Supabase Edge Function: send-email
// Serves transactional emails via Resend API (primary when RESEND_API_KEY is set)
// with automatic fallback to OKLUT SMTP (kindle.herosite.pro:465 SSL).
// Also drains the EMAIL_PENDING retry queue when invoked with { "drain": true }.

declare const Deno: {
  env: { get(key: string): string | undefined }
  connectTls(options: { hostname: string; port: number }): Promise<{
    read(p: Uint8Array): Promise<number | null>
    write(p: Uint8Array): Promise<number>
    close(): void
  }>
  serve(handler: (req: Request) => Response | Promise<Response>): void
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || ''
const RESEND_FROM_EMAIL = Deno.env.get('RESEND_FROM_EMAIL') || 'hr@oklut.com'

const SMTP_HOST = Deno.env.get('SMTP_HOST') || 'kindle.herosite.pro'
const SMTP_PORT = parseInt(Deno.env.get('SMTP_PORT') || '465')
const SMTP_USER = Deno.env.get('SMTP_USER') || 'hr@oklut.com'
const SMTP_PASS = Deno.env.get('SMTP_PASS') || 'Hr@oklut25$'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SUPABASE_SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || ''

const MAX_QUEUE_ATTEMPTS = 3

async function sendViaResend({
  to,
  subject,
  html,
  fromName = 'OKLUT Human Resources',
}: {
  to: string
  subject: string
  html: string
  fromName?: string
}): Promise<{ success: boolean; provider: 'resend'; id: string; response: string }> {
  const plainText = html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${fromName} <${RESEND_FROM_EMAIL}>`,
      to: [to],
      reply_to: SMTP_USER,
      subject,
      html,
      text: plainText,
    }),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(`Resend API error (${res.status}): ${data?.message || data?.name || JSON.stringify(data)}`)
  }

  return {
    success: true,
    provider: 'resend',
    id: data?.id || '',
    response: `Resend OK id=${data?.id || 'sent'}`,
  }
}

async function sendEmail({
  to,
  subject,
  html,
  fromName = 'OKLUT Human Resources',
}: {
  to: string
  subject: string
  html: string
  fromName?: string
}): Promise<{ success: boolean; provider: 'resend' | 'smtp'; response: string; id?: string }> {
  if (RESEND_API_KEY) {
    try {
      const resendRes = await sendViaResend({ to, subject, html, fromName })
      console.log(`[send-email] Delivered via Resend to ${to} (id=${resendRes.id})`)
      return resendRes
    } catch (resendErr: any) {
      console.warn(`[send-email] Resend failed, falling back to SMTP:`, resendErr?.message || resendErr)
    }
  }
  const smtpRes = await sendSmtpEmail({ to, subject, html, fromName })
  return { ...smtpRes, provider: 'smtp' }
}

async function sendSmtpEmail({
  to,
  subject,
  html,
  fromName = 'OKLUT Human Resources',
}: {
  to: string
  subject: string
  html: string
  fromName?: string
}) {
  console.log(`[send-email] Connecting to SMTP server ${SMTP_HOST}:${SMTP_PORT}...`)
  const conn = await Deno.connectTls({
    hostname: SMTP_HOST,
    port: SMTP_PORT,
  })
  console.log(`[send-email] TLS connection established`)

  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  async function readResponse(): Promise<string> {
    let accumulated = ''
    while (true) {
      const buf = new Uint8Array(4096)
      const n = await conn.read(buf)
      if (n === null) break
      accumulated += decoder.decode(buf.subarray(0, n))
      if (accumulated.includes('\n')) {
        const lines = accumulated.split(/\r?\n/).filter(Boolean)
        const lastLine = lines[lines.length - 1] || ''
        if (/^\d{3}(?: |$)/.test(lastLine)) break
      }
    }
    console.log(`[send-email SMTP S]: ${accumulated.trim()}`)
    return accumulated
  }

  async function sendCommand(cmd: string, hideLog = false): Promise<string> {
    if (!hideLog) console.log(`[send-email SMTP C]: ${cmd}`)
    await conn.write(encoder.encode(cmd + '\r\n'))
    return await readResponse()
  }

  try {
    // 1. Initial greeting
    await readResponse()

    // 2. EHLO with sender domain oklut.com (matches sender domain to avoid HELO forgery flags)
    await sendCommand('EHLO oklut.com')

    // 3. AUTH LOGIN
    await sendCommand('AUTH LOGIN')
    await sendCommand(btoa(SMTP_USER))
    const authRes = await sendCommand(btoa(SMTP_PASS), true)
    if (!authRes.startsWith('235')) {
      throw new Error('SMTP Authentication Failed: ' + authRes)
    }

    // 4. MAIL FROM & RCPT TO
    const mailFromRes = await sendCommand(`MAIL FROM:<${SMTP_USER}>`)
    if (!mailFromRes.startsWith('250')) {
      throw new Error('Sender rejected: ' + mailFromRes)
    }
    const rcptRes = await sendCommand(`RCPT TO:<${to}>`)
    if (!rcptRes.startsWith('250')) {
      throw new Error('Recipient rejected: ' + rcptRes)
    }

    // 5. DATA
    const dataInitRes = await sendCommand('DATA')
    if (!dataInitRes.startsWith('354')) {
      throw new Error('SMTP server rejected DATA command: ' + dataInitRes)
    }

    // Generate valid RFC 2822 Message-ID, Date, and multipart/alternative body to pass spam filters
    const messageId = `<${Date.now()}.${Math.random().toString(36).substring(2, 10)}@oklut.com>`
    const dateHeader = new Date().toUTCString()
    const boundary = `boundary_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`

    // Encode subject with RFC 2047 if it contains unicode or emojis to maintain RFC 2822 compliance
    let formattedSubject = subject
    if (/[^\x20-\x7E]/.test(subject)) {
      const bytes = new TextEncoder().encode(subject)
      let binary = ''
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i])
      }
      formattedSubject = `=?UTF-8?B?${btoa(binary)}?=`
    }

    // Generate readable plain text version from html
    const normalizedHtml = html
      .replace(/\r\n/g, '\n')
      .replace(/\n/g, '\r\n')

    const plainText = html
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    const toBase64Wrapped = (input: string) => {
      const bytes = new TextEncoder().encode(input)
      let bin = ''
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
      return (btoa(bin).match(/.{1,76}/g) || ['']).join('\r\n')
    }

    const message = [
      `Date: ${dateHeader}`,
      `Message-ID: ${messageId}`,
      `From: "${fromName}" <${SMTP_USER}>`,
      `Reply-To: ${SMTP_USER}`,
      `To: <${to}>`,
      `Subject: ${formattedSubject}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      `X-Mailer: OKLUT HRMS Enterprise Mailer`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset=utf-8`,
      `Content-Transfer-Encoding: base64`,
      ``,
      toBase64Wrapped(plainText),
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset=utf-8`,
      `Content-Transfer-Encoding: base64`,
      ``,
      toBase64Wrapped(normalizedHtml),
      ``,
      `--${boundary}--`,
      ``,
      `.`
    ].join('\r\n')

    const dataRes = await sendCommand(message)
    await sendCommand('QUIT')

    if (!dataRes.startsWith('250')) {
      throw new Error('Failed to deliver message data: ' + dataRes)
    }

    return { success: true, response: dataRes }
  } finally {
    try {
      conn.close()
    } catch {
      /* already closed */
    }
  }
}

// ---------------------------------------------------------------------------
// Retry-queue drain (production static hosting has no backend to run a worker)
// ---------------------------------------------------------------------------

async function restFetch(path: string, init: RequestInit = {}) {
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
}

interface PendingRow {
  id: string
  entity_type?: string | null
  details?: {
    to?: string
    subject?: string
    html?: string
    refId?: string
    retry_count?: number
    [key: string]: unknown
  } | null
}

async function fetchPendingEmails(limit: number): Promise<PendingRow[]> {
  const res = await restFetch(
    `audit_logs?action=eq.EMAIL_PENDING&select=id,entity_type,details,created_at&order=created_at.asc&limit=${limit}`,
    { method: 'GET' },
  )
  if (!res.ok) {
    throw new Error(`Failed to read email queue: ${res.status} ${await res.text()}`)
  }
  return (await res.json()) as PendingRow[]
}

// Atomically claim a row so concurrent drains (app + cron) never double-send.
async function claimPendingEmail(id: string): Promise<boolean> {
  const res = await restFetch(`audit_logs?id=eq.${encodeURIComponent(id)}&action=eq.EMAIL_PENDING`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ action: 'EMAIL_IN_PROGRESS' }),
  })
  if (!res.ok) return false
  const rows = await res.json().catch(() => [])
  return Array.isArray(rows) && rows.length > 0
}

async function updateAuditLog(id: string, patch: Record<string, unknown>) {
  await restFetch(`audit_logs?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

async function drainEmailQueue(limit = 10) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return { success: false, message: 'Queue drain not configured (missing Supabase env)' }
  }

  const rows = await fetchPendingEmails(limit)
  let sent = 0
  let retried = 0
  let failed = 0

  for (const row of rows) {
    const details: Record<string, any> = row.details || {}
    const to = details.to
    const subject = details.subject
    const html = details.html

    if (!to || !subject || !html) {
      await updateAuditLog(row.id, {
        action: 'EMAIL_FAILED',
        details: {
          ...details,
          last_error: 'Queued email missing to/subject/html',
          last_attempt_at: new Date().toISOString(),
        },
      })
      failed++
      continue
    }

    const claimed = await claimPendingEmail(row.id)
    if (!claimed) continue // another drain worker already took it

    try {
      const result = await sendEmail({ to, subject, html })
      await updateAuditLog(row.id, {
        action: 'EMAIL_SENT',
        entity_type: row.entity_type || (details.alertType as string) || 'candidate_update',
        details: {
          ...details,
          channel: result.provider === 'resend' ? 'supabase-edge-resend-drain' : 'supabase-edge-drain',
          provider: result.provider,
          messageId: result.response,
          delivered_at: new Date().toISOString(),
        },
      })
      sent++
    } catch (err) {
      const retryCount = Number(details.retry_count || 0) + 1
      const terminal = retryCount >= MAX_QUEUE_ATTEMPTS
      await updateAuditLog(row.id, {
        action: terminal ? 'EMAIL_FAILED' : 'EMAIL_PENDING',
        details: {
          ...details,
          retry_count: retryCount,
          last_error: err instanceof Error ? err.message : String(err),
          last_attempt_at: new Date().toISOString(),
        },
      })
      if (terminal) failed++
      else retried++
    }
  }

  return {
    success: true,
    message: `Drain complete: ${sent} sent, ${retried} retried, ${failed} failed`,
    drained: rows.length,
    sent,
    retried,
    failed,
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json().catch(() => ({}))

    if (body?.drain === true || body?.action === 'drain') {
      const limit = Math.min(Math.max(Number(body.limit) || 10, 1), 25)
      const summary = await drainEmailQueue(limit)
      return new Response(JSON.stringify(summary), {
        status: summary.success ? 200 : 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { to, subject, html, fromName } = body

    if (!to || !subject || !html) {
      return new Response(JSON.stringify({ error: 'Missing required parameters (to, subject, html)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const result = await sendEmail({ to, subject, html, fromName })

    return new Response(JSON.stringify({ success: true, provider: result.provider, result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
