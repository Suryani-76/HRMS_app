// Supabase Edge Function: send-email
// Serves transactional emails via OKLUT SMTP (kindle.herosite.pro:465 SSL)

import { serve } from "https://deno.land/std@0.177.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SMTP_HOST = Deno.env.get('SMTP_HOST') || 'kindle.herosite.pro'
const SMTP_PORT = parseInt(Deno.env.get('SMTP_PORT') || '465')
const SMTP_USER = Deno.env.get('SMTP_USER') || 'hr@oklut.com'
const SMTP_PASS = Deno.env.get('SMTP_PASS') || 'Hr@oklut25$'

async function sendSmtpEmail({ to, subject, html, fromName = 'OKLUT Human Resources' }: { to: string; subject: string; html: string; fromName?: string }) {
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

  // 1. Initial greeting
  await readResponse()

  // 2. EHLO with sender domain oklut.com (matches sender domain to avoid HELO forgery flags)
  await sendCommand('EHLO oklut.com')

  // 3. AUTH LOGIN
  await sendCommand('AUTH LOGIN')
  await sendCommand(btoa(SMTP_USER))
  const authRes = await sendCommand(btoa(SMTP_PASS), true)
  if (!authRes.startsWith('235')) {
    conn.close()
    throw new Error('SMTP Authentication Failed: ' + authRes)
  }

  // 4. MAIL FROM & RCPT TO
  await sendCommand(`MAIL FROM:<${SMTP_USER}>`)
  const rcptRes = await sendCommand(`RCPT TO:<${to}>`)
  if (!rcptRes.startsWith('250')) {
    conn.close()
    throw new Error('Recipient rejected: ' + rcptRes)
  }

  // 5. DATA
  await sendCommand('DATA')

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
  conn.close()

  if (!dataRes.startsWith('250')) {
    throw new Error('Failed to deliver message data: ' + dataRes)
  }

  return { success: true, response: dataRes }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { to, subject, html, fromName } = await req.json()

    if (!to || !subject || !html) {
      return new Response(JSON.stringify({ error: 'Missing required parameters (to, subject, html)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const result = await sendSmtpEmail({ to, subject, html, fromName })

    return new Response(JSON.stringify({ success: true, result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
