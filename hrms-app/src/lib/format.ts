import { format, formatDistanceToNow, parseISO, differenceInCalendarDays } from 'date-fns'

export function formatDate(date?: string | null): string {
  if (!date) return '—'
  return format(parseISO(date), 'MMM d, yyyy')
}

export function formatDateTime(date?: string | null): string {
  if (!date) return '—'
  return format(parseISO(date), 'MMM d, yyyy h:mm a')
}

export function formatTime(date?: string | null): string {
  if (!date) return '—'
  return format(parseISO(date), 'h:mm a')
}

export function timeAgo(date?: string | null): string {
  if (!date) return ''
  return formatDistanceToNow(parseISO(date), { addSuffix: true })
}

export function formatCurrency(value?: number | null, compact = false): string {
  const n = Number(value ?? 0)
  const opts: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }
  if (compact) {
    return new Intl.NumberFormat('en-IN', {
      ...opts,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(n)
  }
  return new Intl.NumberFormat('en-IN', opts).format(n)
}

export function formatNumber(value?: number | null): string {
  return new Intl.NumberFormat('en-IN').format(Number(value ?? 0))
}

export function hoursBetween(start?: string | null, end?: string | null): number {
  if (!start || !end) return 0
  const diff = new Date(end).getTime() - new Date(start).getTime()
  return Math.max(0, diff / (1000 * 60 * 60))
}

export function formatHours(hours?: number | null): string {
  const h = Number(hours ?? 0)
  const hh = Math.floor(h)
  const mm = Math.round((h - hh) * 60)
  return `${hh}h ${mm}m`
}

export function currentPayPeriod(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function monthName(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return format(new Date(y, (m || 1) - 1, 1), 'MMMM yyyy')
}

export function isToday(date?: string | null): boolean {
  if (!date) return false
  return format(new Date(), 'yyyy-MM-dd') === date
}

export function daysBetween(start: string, end: string): number {
  return differenceInCalendarDays(parseISO(end), parseISO(start)) + 1
}

export function todayISO(): string {
  return format(new Date(), 'yyyy-MM-dd')
}

export function toDateInput(date?: string | null): string {
  return date ? (date.length > 10 ? date.slice(0, 10) : date) : ''
}

export function getMaxDobForAge(minYears = 18): string {
  const today = new Date()
  const cutoff = new Date(today.getFullYear() - minYears, today.getMonth(), today.getDate())
  const yyyy = cutoff.getFullYear()
  const mm = String(cutoff.getMonth() + 1).padStart(2, '0')
  const dd = String(cutoff.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function isMinimumAge(dobStr?: string | null, minYears = 18): boolean {
  if (!dobStr) return false
  const match = dobStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const dobDate = new Date(year, month - 1, day)
  if (
    Number.isNaN(dobDate.getTime()) ||
    dobDate.getFullYear() !== year ||
    dobDate.getMonth() !== month - 1 ||
    dobDate.getDate() !== day
  ) {
    return false
  }
  const today = new Date()
  const cutoff = new Date(today.getFullYear() - minYears, today.getMonth(), today.getDate())
  return dobDate <= cutoff
}

export function extractJobClosingDate(description?: string | null): string | null {
  if (!description) return null
  const match = description.match(/\[Last Date:\s*([^\]]+)\]/i)
  const raw = match?.[1]?.trim()
  return raw || null
}

function normalizeDateString(rawDate?: string | null): string | null {
  if (!rawDate) return null
  const trimmed = rawDate.trim()
  if (!trimmed) return null

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/)
  if (isoMatch) {
    const [, yStr, mStr, dStr] = isoMatch
    const y = Number(yStr)
    const m = Number(mStr)
    const d = Number(dStr)
    const dt = new Date(y, m - 1, d)
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return `${yStr}-${mStr}-${dStr}`
    }
    return null
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (dmyMatch) {
    const [, dRaw, mRaw, yStr] = dmyMatch
    const y = Number(yStr)
    const m = Number(mRaw)
    const d = Number(dRaw)
    const dt = new Date(y, m - 1, d)
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return `${yStr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
    return null
  }

  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return null
  return format(parsed, 'yyyy-MM-dd')
}

export function isClosingDatePassed(dateStr?: string | null, referenceDate = new Date()): boolean {
  const normalized = normalizeDateString(dateStr)
  if (!normalized) return false
  const todayStr = format(referenceDate, 'yyyy-MM-dd')
  return todayStr > normalized
}

export function isJobClosingDateExpired(description?: string | null, referenceDate = new Date()): boolean {
  const closingDate = extractJobClosingDate(description)
  return isClosingDatePassed(closingDate, referenceDate)
}
