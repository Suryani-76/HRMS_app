import { useMemo, useRef, useState } from 'react'
import {
  CalendarClock,
  Loader2,
  Check,
  X,
  CalendarPlus,
  ShieldCheck,
  Search,
  User,
  Calendar,
  Clock,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { TableSkeleton } from '@/components/shared/skeletons'
import { PaginationBar } from '@/components/shared/pagination-bar'
import { StatusPill } from '@/components/shared/status-pill'
import { cn } from '@/lib/utils'
import {
  useLeaveRequests,
  useLeaveTypes,
  useLeaveBalances,
  useApplyLeave,
  useReviewLeave,
  useCancelLeave,
  useDeleteLeaveRequest,
} from '@/hooks/use-queries'
import type { LeaveRequest } from '@/hooks/use-queries'
import { getHalfDayDetails } from '@/lib/api/attendance'
import { useAuth } from '@/features/auth/auth-context'
import { formatDate, formatDateTime, daysBetween } from '@/lib/format'
import { toast } from 'sonner'

const PAGE_SIZE = 12

function LeaveBalances({ employeeId }: { employeeId: string }) {
  const { data: balances = [] } = useLeaveBalances(employeeId, new Date().getFullYear())
  if (balances.length === 0) return <EmptyState title="No balances yet" description="Balances appear after account setup." />
  return (
    <div className="space-y-3">
      {balances.map((b) => {
        const remaining = Math.max(0, b.allocated - b.used)
        const pct = b.allocated > 0 ? Math.min(100, (remaining / b.allocated) * 100) : 0
        const displayRemaining = Number(remaining.toFixed(1))
        const displayAllocated = Number(b.allocated.toFixed(1))
        const displayUsed = Number(b.used.toFixed(1))
        return (
          <div key={b.id} className="rounded-lg border p-3.5 bg-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-sm text-slate-900">{b.leave_type?.name}</p>
                <p className="text-xs text-muted-foreground">{b.leave_type?.is_paid ? 'Paid Leave' : 'Unpaid'}</p>
              </div>
              <div className="text-right">
                <p className="text-base font-bold text-slate-900">{displayRemaining}<span className="text-xs text-muted-foreground font-normal">/{displayAllocated}</span></p>
                <p className="text-[11px] text-muted-foreground">{displayUsed} used</p>
              </div>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full ${pct > 40 ? 'bg-primary' : pct > 15 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ApplyLeaveDialog({
  open,
  onOpenChange,
  employeeId,
  isHrOrManager,
  isHr,
  isAdmin,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  employeeId?: string
  isHrOrManager?: boolean
  isHr?: boolean
  isAdmin?: boolean
}) {
  const { data: types = [] } = useLeaveTypes()
  const apply = useApplyLeave()

  const [durationMode, setDurationMode] = useState<'full' | 'half'>('full')
  const [halfSession, setHalfSession] = useState<'first_half' | 'second_half'>('first_half')
  const [singleDate, setSingleDate] = useState('')
  const [typeId, setTypeId] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')
  const isSubmittingRef = useRef(false)

  const days = durationMode === 'half'
    ? (singleDate ? 0.5 : 0)
    : (start && end ? Math.max(1, daysBetween(start, end)) : 0)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingRef.current || apply.isPending) return
    const finalStart = durationMode === 'half' ? singleDate : start
    const finalEnd = durationMode === 'half' ? singleDate : end
    if (!typeId) {
      toast.error('Please select a leave type.')
      return
    }
    if (!finalStart || !finalEnd) {
      toast.error('Please select leave start and end date.')
      return
    }
    if (finalEnd < finalStart) {
      toast.error('End date cannot be earlier than start date.')
      return
    }

    isSubmittingRef.current = true
    try {
      const sessionText = durationMode === 'half'
        ? (halfSession === 'first_half' ? 'First Half (9:30 AM to 1:30 PM)' : 'Second Half (2:30 PM to 6:30 PM)')
        : ''
      const formattedReason = durationMode === 'half'
        ? `[Half Day: ${sessionText}] ${reason.trim()}`
        : reason.trim()

      await apply.mutateAsync({
        employee_id: employeeId || '',
        leave_type_id: typeId,
        start_date: finalStart,
        end_date: finalEnd,
        days: durationMode === 'half' ? 0.5 : days,
        reason: formattedReason,
        status: isAdmin ? 'approved' : 'pending',
        isAdmin,
        isHr,
        is_half_day: durationMode === 'half',
        half_day_session: durationMode === 'half' ? halfSession : undefined,
      })

      const halfDayNotice = durationMode === 'half' ? ` (${sessionText})` : ''
      if (isAdmin) {
        toast.success(`Leave recorded and automatically approved ✓${halfDayNotice}`)
      } else if (isHrOrManager) {
        toast.success(`Leave request submitted! Routed to Admin / CEO (ceo@oklut.com) for approval.${halfDayNotice}`)
      } else {
        toast.success(`Leave request submitted to HR / Manager for approval.${halfDayNotice}`)
      }

      onOpenChange(false)
      setDurationMode('full')
      setHalfSession('first_half')
      setSingleDate('')
      setTypeId('')
      setStart('')
      setEnd('')
      setReason('')
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit leave request')
    } finally {
      isSubmittingRef.current = false
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto custom-scrollbar pr-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-indigo-600" />
            {isAdmin ? 'Record Leave (Directly Approved)' : 'Apply for Leave'}
          </DialogTitle>
          <DialogDescription>
            {isAdmin
              ? 'Directly log approved leave dates into company attendance records.'
              : 'Select leave category, duration (Full Day or Half Day), and dates.'}
          </DialogDescription>
        </DialogHeader>

        {isAdmin ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-900">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Admin Direct Approval:</span> As System Admin / CEO, your leave does not need to be sent for approval — it is automatically approved and recorded in the company system.
            </div>
          </div>
        ) : isHrOrManager && (
          <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/80 p-3.5 text-xs text-indigo-900">
            <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">HR / Executive Routing Notice:</span> As an HR or Management member, your leave request is routed directly to the <strong>Admin / CEO (ceo@oklut.com)</strong> for approval.
            </div>
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label>Leave type *</Label>
            <Select value={typeId || undefined} onValueChange={setTypeId} required>
              <SelectTrigger><SelectValue placeholder="Select leave category" /></SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name} {t.is_paid ? '(Paid)' : '(Unpaid)'} - {t.days_per_year} days/year
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Leave Duration Option: Full Day vs Half Day */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Leave Duration *</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDurationMode('full')}
                className={`flex items-center justify-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all ${
                  durationMode === 'full'
                    ? 'border-indigo-600 bg-indigo-50/70 text-indigo-700 font-semibold shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Calendar className="h-4 w-4" />
                <span>Full Day Leave</span>
              </button>
              <button
                type="button"
                onClick={() => setDurationMode('half')}
                className={`flex items-center justify-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all ${
                  durationMode === 'half'
                    ? 'border-indigo-600 bg-indigo-50/70 text-indigo-700 font-semibold shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>Half Day Leave (0.5)</span>
              </button>
            </div>
          </div>

          {durationMode === 'full' ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Start date *</Label>
                <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>End date *</Label>
                <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Leave date *</Label>
                <Input type="date" value={singleDate} onChange={(e) => setSingleDate(e.target.value)} required />
              </div>

              {/* Half Day Session Cards */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-slate-700">Select Half Day Session *</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* First Half */}
                  <div
                    onClick={() => setHalfSession('first_half')}
                    className={`cursor-pointer rounded-xl border p-3 transition-all ${
                      halfSession === 'first_half'
                        ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">First Half</span>
                      <Badge variant="outline" className="text-[10px] bg-white text-indigo-700 border-indigo-200 px-1.5 py-0 font-medium">
                        Morning
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                      <Clock className="h-3.5 w-3.5 text-indigo-500" />
                      <span>9:30 AM to 1:30 PM</span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Attend afternoon work starting at 2:30 PM
                    </p>
                  </div>

                  {/* Second Half */}
                  <div
                    onClick={() => setHalfSession('second_half')}
                    className={`cursor-pointer rounded-xl border p-3 transition-all ${
                      halfSession === 'second_half'
                        ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">Second Half</span>
                      <Badge variant="outline" className="text-[10px] bg-white text-indigo-700 border-indigo-200 px-1.5 py-0 font-medium">
                        Afternoon
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                      <Clock className="h-3.5 w-3.5 text-indigo-500" />
                      <span>2:30 PM to 6:30 PM</span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Attend morning work ending at 1:30 PM
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {days > 0 && (
            <div className="rounded-xl bg-slate-50 border p-3 text-xs text-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-indigo-600" />
                <span className="font-medium">Total Duration:</span>
              </div>
              <div className="text-right">
                <span className="font-bold text-indigo-600 text-sm">
                  {durationMode === 'half' ? '0.5 working day' : `${days} working day${days > 1 ? 's' : ''}`}
                </span>
                {durationMode === 'half' && (
                  <span className="block text-[11px] text-slate-500 font-mono mt-0.5">
                    {halfSession === 'first_half' ? 'First Half: 9:30 AM to 1:30 PM' : 'Second Half: 2:30 PM to 6:30 PM'}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>{isAdmin ? 'Purpose / Notes *' : 'Reason / Handover Notes *'}</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder={isAdmin ? "e.g. Executive off-site / Half day appointment / Personal leave" : "e.g. Attending family wedding / Doctor appointment / Urgent personal work"}
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={apply.isPending}>
              {apply.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isAdmin ? 'Record Approved Leave' : 'Submit Request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ManagerLeave() {
  const { employee, isAdmin } = useAuth()
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const { data: requests = [], isLoading, isError, refetch } = useLeaveRequests({ status: status !== 'all' ? status : undefined })
  const review = useReviewLeave()
  const deleteLeave = useDeleteLeaveRequest()
  const [page, setPage] = useState(1)
  const [expandedReasons, setExpandedReasons] = useState<Record<string, boolean>>({})
  const [selectedLeaveDetail, setSelectedLeaveDetail] = useState<LeaveRequest | null>(null)
  const [leaveToDelete, setLeaveToDelete] = useState<LeaveRequest | null>(null)

  const toggleExpandReason = (id: string) => {
    setExpandedReasons((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const filtered = useMemo(() => {
    return requests.filter((r) => {
      if (!search) return true
      const s = search.toLowerCase()
      const name = `${r.employee?.first_name ?? ''} ${r.employee?.last_name ?? ''}`.toLowerCase()
      const code = (r.employee?.employee_code ?? '').toLowerCase()
      const reason = (r.reason ?? '').toLowerCase()
      return name.includes(s) || code.includes(s) || reason.includes(s)
    })
  }, [requests, search])

  const paged = useMemo(() => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [filtered, page])

  const handleReview = (id: string, newStatus: 'approved' | 'rejected', empName?: string) => {
    review.mutate(
      { id, status: newStatus, comment: isAdmin ? 'Reviewed & Approved by Admin/CEO' : 'Reviewed & Approved by HR' },
      {
        onSuccess: () => {
          toast.success(`Leave request for ${empName || 'employee'} ${newStatus === 'approved' ? 'Approved ✓' : 'Rejected ✕'}`)
        }
      }
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              placeholder="Search employee name or code..."
              className="pl-9 h-9"
            />
          </div>
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
            <SelectTrigger className="w-44 h-9"><SelectValue placeholder="Filter by status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Logged in as Admin / CEO (Full Approval Authority)
          </div>
        )}
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableSkeleton rows={8} />
      ) : paged.length === 0 ? (
        <EmptyState title="No leave requests" description="There are no leave requests matching this filter." icon={CalendarClock} />
      ) : (
        <>
          <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-semibold text-muted-foreground">
                    <th className="px-4 py-3.5 whitespace-nowrap">Employee</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Department</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Leave Type</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Dates & Duration</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Reason</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Applied At</th>
                    <th className="px-4 py-3.5 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3.5 text-right whitespace-nowrap">Approval Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((r) => {
                    const isSelfRequest = Boolean(employee?.id && r.employee_id === employee.id)
                    const isHrApplicant =
                      r.employee?.department?.name === 'Human Resources' ||
                      r.employee?.department?.name === 'HR' ||
                      (r as any).employee?.department_id === '00000000-0000-4000-8000-0000000000d2' ||
                      (r as any).employee?.department_id === 'dept-2'
                    const halfDay = getHalfDayDetails(r)

                    return (
                      <tr key={r.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center gap-2">
                            <div className="h-8 w-8 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                              {r.employee?.first_name?.[0]}{r.employee?.last_name?.[0]}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 flex items-center gap-1.5 whitespace-nowrap">
                                {r.employee?.first_name} {r.employee?.last_name}
                                {isSelfRequest && <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-normal">(You)</span>}
                              </p>
                              <p className="text-xs text-muted-foreground whitespace-nowrap">{r.employee?.employee_code ?? 'EMP'}</p>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                          {isHrApplicant ? (
                            <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 font-semibold text-[11px]">
                              HR Department
                            </Badge>
                          ) : (
                            <span className="text-xs font-medium text-slate-700">
                              {r.employee?.department?.name ?? 'General'}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                          <span className="font-medium text-slate-800">{r.leave_type?.name}</span>
                          <p className="text-[10px] text-muted-foreground">{r.leave_type?.is_paid ? 'Paid' : 'Unpaid'}</p>
                        </td>

                        <td className="px-4 py-3 align-middle min-w-[215px]">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5 whitespace-nowrap font-medium text-slate-800">
                              <span>{formatDate(r.start_date)}</span>
                              {r.start_date !== r.end_date && (
                                <>
                                  <span className="text-slate-400">→</span>
                                  <span>{formatDate(r.end_date)}</span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <span className="text-xs font-semibold text-indigo-600">
                                {r.days} day{r.days === 1 ? '' : 's'}
                              </span>
                              {halfDay.isHalfDay && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-blue-50 text-blue-700 border-blue-200 font-semibold whitespace-nowrap">
                                  Half Day
                                </Badge>
                              )}
                            </div>
                            {halfDay.isHalfDay && (
                              <span className="inline-flex w-fit items-center text-[11px] text-slate-600 font-mono bg-slate-100 px-2 py-0.5 rounded whitespace-nowrap">
                                {halfDay.sessionLabel}: {halfDay.timing}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-middle min-w-[200px] max-w-[300px]">
                          {!r.reason ? (
                            <span className="text-xs text-muted-foreground italic">No reason stated</span>
                          ) : (
                            <div className="space-y-1">
                              <p
                                className={cn(
                                  'text-xs text-slate-700 leading-relaxed',
                                  expandedReasons[r.id]
                                    ? 'whitespace-pre-wrap break-words'
                                    : 'line-clamp-2'
                                )}
                              >
                                {r.reason}
                              </p>
                              {r.reason.length > 35 && (
                                <div className="flex items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandReason(r.id)}
                                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 transition-colors inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    {expandedReasons[r.id] ? (
                                      <>
                                        View less <ChevronUp className="h-3 w-3" />
                                      </>
                                    ) : (
                                      <>
                                        View more <ChevronDown className="h-3 w-3" />
                                      </>
                                    )}
                                  </button>
                                  <span className="text-slate-300">·</span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedLeaveDetail(r)}
                                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 transition-colors inline-flex items-center gap-1 cursor-pointer"
                                    title="View complete leave details"
                                  >
                                    Full view <Eye className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 align-middle text-xs text-muted-foreground whitespace-nowrap">
                          {formatDateTime(r.applied_at)}
                        </td>

                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                          <StatusPill status={r.status ?? 'pending'} />
                        </td>

                        <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {r.status === 'pending' ? (
                              isSelfRequest && !isAdmin ? (
                                <span className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded-md">
                                  Pending Admin / CEO
                                </span>
                              ) : (
                                <>
                                  <Button
                                    size="sm"
                                    variant="success"
                                    className="h-8 px-2.5 text-xs font-semibold"
                                    title={isAdmin ? "Approve as Admin/CEO" : "Approve Leave Request"}
                                    onClick={() => handleReview(r.id, 'approved', r.employee?.first_name)}
                                    disabled={review.isPending}
                                  >
                                    <Check className="h-3.5 w-3.5 mr-1" /> Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    className="h-8 px-2.5 text-xs font-semibold"
                                    title={isAdmin ? "Reject as Admin/CEO" : "Reject Leave Request"}
                                    onClick={() => handleReview(r.id, 'rejected', r.employee?.first_name)}
                                    disabled={review.isPending}
                                  >
                                    <X className="h-3.5 w-3.5 mr-1" /> Reject
                                  </Button>
                                </>
                              )
                            ) : r.status === 'cancelled' ? (
                              <span className="text-xs text-muted-foreground italic mr-1">Cancelled by User</span>
                            ) : (
                              <span className="text-xs text-slate-500 font-medium mr-1">
                                {r.status === 'approved' ? '✓ Approved' : '✕ Rejected'}
                              </span>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                              title="Delete Leave Request"
                              onClick={() => setLeaveToDelete(r)}
                              disabled={deleteLeave.isPending}
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <PaginationBar page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </>
      )}

      {/* Complete Leave Reason & Full Details Modal Dialog */}
      <Dialog open={Boolean(selectedLeaveDetail)} onOpenChange={(open) => !open && setSelectedLeaveDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <span className="font-semibold text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                {selectedLeaveDetail?.leave_type?.name} ({selectedLeaveDetail?.leave_type?.is_paid ? 'Paid' : 'Unpaid'})
              </span>
              {selectedLeaveDetail?.status && <StatusPill status={selectedLeaveDetail.status} />}
            </div>
            <DialogTitle className="text-base font-bold pt-1">
              Complete Leave Request Details
            </DialogTitle>
            <DialogDescription className="text-xs">
              Full application information and complete reason statement entered by the employee.
            </DialogDescription>
          </DialogHeader>

          {selectedLeaveDetail && (
            <div className="space-y-4 py-2 text-xs">
              {/* Employee info */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Employee:</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedLeaveDetail.employee?.first_name} {selectedLeaveDetail.employee?.last_name}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Employee ID:</span>
                  <span className="font-mono">{selectedLeaveDetail.employee?.employee_code || 'EMP'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Department:</span>
                  <span>{selectedLeaveDetail.employee?.department?.name || 'General'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Applied At:</span>
                  <span>{formatDateTime(selectedLeaveDetail.applied_at)}</span>
                </div>
              </div>

              {/* Leave schedule */}
              <div className="p-3 rounded-lg border bg-card space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  Leave Schedule & Duration
                </span>
                <p className="font-medium text-slate-800 dark:text-slate-200 text-sm">
                  {formatDate(selectedLeaveDetail.start_date)}
                  {selectedLeaveDetail.start_date !== selectedLeaveDetail.end_date && ` → ${formatDate(selectedLeaveDetail.end_date)}`}
                  <span className="text-indigo-600 font-bold ml-2">
                    ({selectedLeaveDetail.days} day{selectedLeaveDetail.days === 1 ? '' : 's'})
                  </span>
                </p>
                {getHalfDayDetails(selectedLeaveDetail).isHalfDay && (
                  <p className="text-[11px] text-slate-600 font-mono mt-0.5">
                    {getHalfDayDetails(selectedLeaveDetail).sessionLabel}: {getHalfDayDetails(selectedLeaveDetail).timing}
                  </p>
                )}
              </div>

              {/* Full reason card */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-indigo-600" />
                  Full Reason Entered by Employee:
                </Label>
                <div className="p-3.5 rounded-xl border border-indigo-100 dark:border-indigo-900 bg-indigo-50/30 dark:bg-indigo-950/20 text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words max-h-60 overflow-y-auto">
                  {selectedLeaveDetail.reason || (
                    <span className="italic text-muted-foreground">No specific reason was provided for this leave.</span>
                  )}
                </div>
              </div>

              {/* Admin / Review comment if already approved or rejected */}
              {selectedLeaveDetail.admin_comment && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
                  <span className="font-semibold block">Approval / Review Remarks:</span>
                  <p className="mt-0.5">{selectedLeaveDetail.admin_comment}</p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            {selectedLeaveDetail?.status === 'pending' && (
              <div className="flex items-center gap-2 mr-auto">
                <Button
                  size="sm"
                  variant="success"
                  className="h-8 text-xs font-semibold"
                  onClick={() => {
                    handleReview(selectedLeaveDetail.id, 'approved', selectedLeaveDetail.employee?.first_name)
                    setSelectedLeaveDetail(null)
                  }}
                  disabled={review.isPending}
                >
                  <Check className="h-3.5 w-3.5 mr-1" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-8 text-xs font-semibold"
                  onClick={() => {
                    handleReview(selectedLeaveDetail.id, 'rejected', selectedLeaveDetail.employee?.first_name)
                    setSelectedLeaveDetail(null)
                  }}
                  disabled={review.isPending}
                >
                  <X className="h-3.5 w-3.5 mr-1" /> Reject
                </Button>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => setSelectedLeaveDetail(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Leave Confirmation Dialog */}
      <Dialog open={Boolean(leaveToDelete)} onOpenChange={(open) => !open && setLeaveToDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Delete Leave Request
            </DialogTitle>
            <DialogDescription className="text-xs">
              Are you sure you want to permanently delete this leave request
              {leaveToDelete?.employee ? ` for ${leaveToDelete.employee.first_name} ${leaveToDelete.employee.last_name}` : ''}?
              This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLeaveToDelete(null)}
              disabled={deleteLeave.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteLeave.isPending}
              onClick={() => {
                if (!leaveToDelete) return
                deleteLeave.mutate(leaveToDelete.id, {
                  onSuccess: () => {
                    if (selectedLeaveDetail?.id === leaveToDelete.id) {
                      setSelectedLeaveDetail(null)
                    }
                    setLeaveToDelete(null)
                  },
                })
              }}
            >
              {deleteLeave.isPending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function EmployeeLeaveTab({
  employeeId,
  isHrOrManager,
  isAdmin,
  onApplyClick,
}: {
  employeeId: string
  isHrOrManager?: boolean
  isAdmin?: boolean
  onApplyClick: () => void
}) {
  const { data: rawRequests = [], isLoading } = useLeaveRequests({
    employeeId: employeeId || '__unlinked_employee__',
  })
  const requests = employeeId ? rawRequests.filter((r) => r.employee_id === employeeId) : []
  const cancel = useCancelLeave()
  const [expandedReasons, setExpandedReasons] = useState<Record<string, boolean>>({})
  const toggleExpand = (id: string) => setExpandedReasons((p) => ({ ...p, [id]: !p[id] }))

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="text-base">{isAdmin ? 'My Recorded Leaves' : 'My Leave Requests'}</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {isAdmin
                    ? 'Your logged company leaves (automatically approved as Admin / CEO).'
                    : isHrOrManager
                    ? 'Your submitted leave requests routed to Admin / CEO.'
                    : 'Track your applications and approvals.'}
                </p>
              </div>
              <Button onClick={onApplyClick} size="sm">
                <CalendarPlus className="mr-2 h-4 w-4" /> {isAdmin ? 'Record Leave' : 'Apply Leave'}
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <TableSkeleton rows={4} />
              ) : requests.length === 0 ? (
                <EmptyState title="No leave records" description={isAdmin ? "You haven't recorded any leaves yet." : "You haven't submitted any leave requests yet."} icon={CalendarClock} />
              ) : (
                <div className="divide-y">
                  {requests.map((r) => {
                    const halfDay = getHalfDayDetails(r)
                    return (
                      <div key={r.id} className="flex items-center justify-between gap-3 p-4 hover:bg-slate-50/50 transition-colors">
                        <div>
                          <p className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 flex-wrap">
                            <span>{r.leave_type?.name}</span>
                            <span className="text-indigo-600">· {r.days} day{r.days === 1 ? '' : 's'}</span>
                            {halfDay.isHalfDay && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-blue-50 text-blue-700 border-blue-200 font-semibold">
                                Half Day ({halfDay.sessionLabel})
                              </Badge>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(r.start_date)}
                            {r.start_date !== r.end_date && ` → ${formatDate(r.end_date)}`}
                            {halfDay.isHalfDay && ` (${halfDay.timing})`}
                            {' · '}
                            {r.status === 'approved' && isAdmin ? 'Recorded on' : 'Applied on'} {formatDate(r.applied_at)}
                          </p>
                          {r.reason && (
                            <div className="mt-1">
                              <p
                                className={cn(
                                  'text-xs text-slate-600 italic leading-relaxed',
                                  !expandedReasons[r.id] && 'line-clamp-2'
                                )}
                              >
                                "{r.reason}"
                              </p>
                              {r.reason.length > 70 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(r.id)}
                                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 transition-colors inline-flex items-center gap-0.5 cursor-pointer mt-0.5"
                                >
                                  {expandedReasons[r.id] ? (
                                    <>
                                      View less <ChevronUp className="h-3 w-3" />
                                    </>
                                  ) : (
                                    <>
                                      View more <ChevronDown className="h-3 w-3" />
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                          {r.admin_comment && (
                            <p className="mt-1 text-xs text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded inline-block font-medium">
                              {r.admin_comment}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusPill status={r.status ?? 'pending'} />
                          {r.status === 'pending' && (
                            <Button variant="outline" size="sm" className="h-7 text-xs text-red-600 hover:bg-red-50" onClick={() => cancel.mutate(r.id)}>
                              Cancel
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader><CardTitle className="text-base">Leave Balances</CardTitle></CardHeader>
          <CardContent><LeaveBalances employeeId={employeeId} /></CardContent>
        </Card>
      </div>
    </div>
  )
}

export default function LeavePage() {
  const { user, employee, isManager, isAdmin } = useAuth()
  const [applyOpen, setApplyOpen] = useState(false)
  const { data: allRequests = [] } = useLeaveRequests({ status: 'pending' })
  const pendingCount = allRequests.length

  // Only use current authenticated employee ID - never hijack other employees
  const effectiveEmployeeId = employee?.id || user?.employee_id || ''
  const isHrOrManager = isManager || Boolean(user?.role?.name === 'HR' || user?.role?.name === 'Admin' || user?.role?.name === 'Manager')

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title="Leave Management"
          description={
            isAdmin
              ? 'Review and manage employee and HR leave requests across all departments.'
              : isHrOrManager
              ? 'Review employee leaves, submit your own leave request to Admin/CEO, and track balances.'
              : 'Apply for leave and track your balances.'
          }
        />
        {!isAdmin && (
          <Button onClick={() => setApplyOpen(true)} className="sm:self-start">
            <CalendarPlus className="mr-2 h-4 w-4" /> Apply for Leave
          </Button>
        )}
      </div>

      {isAdmin ? (
        // Admin solely reviews and manages all company leave requests
        <ManagerLeave />
      ) : isHrOrManager ? (
        <Tabs defaultValue="requests" className="space-y-4">
          <TabsList className="grid w-full grid-cols-2 max-w-md">
            <TabsTrigger value="requests" className="flex items-center gap-2">
              Review Requests
              {pendingCount > 0 && (
                <span className="rounded-full bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2">
                  {pendingCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="my-leaves" className="flex items-center gap-2">
              <User className="h-3.5 w-3.5" /> My Leaves & Balances
            </TabsTrigger>
          </TabsList>

          <TabsContent value="requests" className="mt-4">
            <ManagerLeave />
          </TabsContent>

          <TabsContent value="my-leaves" className="mt-4">
            <EmployeeLeaveTab
              employeeId={effectiveEmployeeId}
              isHrOrManager={isHrOrManager}
              isAdmin={false}
              onApplyClick={() => setApplyOpen(true)}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <EmployeeLeaveTab
          employeeId={effectiveEmployeeId}
          isHrOrManager={false}
          isAdmin={false}
          onApplyClick={() => setApplyOpen(true)}
        />
      )}

      {/* Single Consolidated Apply Leave Dialog */}
      {!isAdmin && (
        <ApplyLeaveDialog
          open={applyOpen}
          onOpenChange={setApplyOpen}
          employeeId={effectiveEmployeeId}
          isHrOrManager={isHrOrManager}
          isHr={user?.role?.name?.toUpperCase() === 'HR'}
          isAdmin={false}
        />
      )}
    </div>
  )
}

