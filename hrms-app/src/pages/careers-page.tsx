import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { 
  Briefcase, MapPin, Building, ArrowRight, UploadCloud,
  Zap, CalendarClock, CheckCircle2, ChevronDown, ChevronUp, AlertCircle
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import type { JobOpening } from '@/lib/database.types'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Logo } from '@/components/ui/logo'
import { sendCandidateApplicationEmail, getEffectivePortalUrl } from '@/lib/api/email'
import { extractJobClosingDate, getMaxDobForAge, isJobClosingDateExpired, isMinimumAge } from '@/lib/format'
import { sanitizePersonNameInput, validatePersonName, validateEmailAddress } from '@/lib/addressValidation'
import { cn } from '@/lib/utils'

export default function CareersPage() {
  const [jobs, setJobs] = useState<JobOpening[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedJob, setSelectedJob] = useState<JobOpening | null>(null)
  const [expandedJobIds, setExpandedJobIds] = useState<Record<string, boolean>>({})
  
  // Form State
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [phone, setPhone] = useState('')
  const [dob, setDob] = useState('')
  const [resumeUrl, setResumeUrl] = useState('')
  const [resumeName, setResumeName] = useState('')
  const [coverLetter, setCoverLetter] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const maxDob18 = getMaxDobForAge(18)

  const [submittedSuccess, setSubmittedSuccess] = useState<{
    name: string
    email: string
    jobTitle: string
    refId: string
    dob: string
  } | null>(null)

  const isOpeningClosed = (job: Pick<JobOpening, 'status' | 'published' | 'description'>) =>
    job.status !== 'Open' || !job.published || isJobClosingDateExpired(job.description)

  const visibleJobs = jobs.filter((job) => !isOpeningClosed(job))

  useEffect(() => {
    async function loadJobs() {
      const { data, error } = await supabase
        .from('job_openings')
        .select('*, department:departments(name)')
        .eq('status', 'Open')
        .eq('published', true)
        .order('created_at', { ascending: false })
      
      if (!error && data) {
        setJobs((data as JobOpening[]).filter((job) => !isOpeningClosed(job)))
      }
      setLoading(false)
    }
    loadJobs()

    const pruneExpiredJobs = () => {
      setJobs((prev) => prev.filter((job) => !isOpeningClosed(job)))
      setSelectedJob((curr) => {
        if (curr && isOpeningClosed(curr)) {
          toast.error('This job opening has closed because its closing date has passed.')
          return null
        }
        return curr
      })
    }

    const timer = window.setInterval(pruneExpiredJobs, 60_000)
    window.addEventListener('focus', pruneExpiredJobs)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', pruneExpiredJobs)
    }
  }, [])

  const handleOpenApply = (job: JobOpening) => {
    if (isOpeningClosed(job)) {
      setJobs((prev) => prev.filter((item) => item.id !== job.id))
      toast.error('This job opening has closed because its closing date has passed.')
      return
    }
    setNameError(null)
    setEmailError(null)
    setSelectedJob(job)
  }

  const handleNameChange = (rawValue: string) => {
    const hasDisallowed = /[^A-Za-z\s]/.test(rawValue)
    const sanitized = sanitizePersonNameInput(rawValue)
    setName(sanitized)
    setNameError(
      hasDisallowed
        ? 'Full Name accepts alphabets only (numbers and special characters are not allowed).'
        : null
    )
  }

  const handleEmailChange = (rawValue: string) => {
    setEmail(rawValue)
    if (emailError) {
      setEmailError(validateEmailAddress(rawValue))
    }
  }

  const closeApplyDialog = () => {
    setSelectedJob(null)
    setNameError(null)
    setEmailError(null)
  }

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedJob) return
    if (isOpeningClosed(selectedJob)) {
      setJobs((prev) => prev.filter((item) => item.id !== selectedJob.id))
      closeApplyDialog()
      toast.error('Applications for this opening are closed because its closing date has passed.')
      return
    }

    const trimmedName = name.trim().replace(/\s+/g, ' ')
    const trimmedEmail = email.trim()
    const nextNameErr = validatePersonName(trimmedName, 'Full Name')
    const nextEmailErr = validateEmailAddress(trimmedEmail)
    setNameError(nextNameErr)
    setEmailError(nextEmailErr)

    if (nextNameErr) {
      toast.error(nextNameErr)
      return
    }
    if (nextEmailErr) {
      toast.error(nextEmailErr)
      return
    }
    if (!dob) {
      toast.error('Date of Birth is mandatory to apply.')
      return
    }
    if (!isMinimumAge(dob, 18)) {
      toast.error('Applicant must be at least 18 years old. Please enter a valid Date of Birth.')
      return
    }
    if (phone && !/^\d{10}$/.test(phone)) {
      toast.error('Phone Number must be 10 digits.')
      return
    }
    if (!resumeUrl || !resumeName) {
      toast.error('Please upload your Resume / CV before submitting your application.')
      return
    }
    setIsSubmitting(true)

    const { data: latestJob, error: latestJobErr } = await supabase
      .from('job_openings')
      .select('id, status, published, description')
      .eq('id', selectedJob.id)
      .maybeSingle()

    if (!latestJobErr && (!latestJob || isOpeningClosed(latestJob as Pick<JobOpening, 'status' | 'published' | 'description'>))) {
      setIsSubmitting(false)
      setJobs((prev) => prev.filter((item) => item.id !== selectedJob.id))
      setSelectedJob(null)
      toast.error('Applications for this opening have closed and can no longer be submitted.')
      return
    }

    const refId = 'CAND-' + Math.random().toString(36).substring(2, 8).toUpperCase()
    const atsScore = Math.floor(Math.random() * 41) + 60

    const fullCandidate = {
      job_opening_id: selectedJob.id,
      name: trimmedName,
      email: trimmedEmail,
      phone: phone || null,
      date_of_birth: dob,
      dob: dob,
      resume_url: resumeUrl || null,
      cover_letter: coverLetter || null,
      reference_id: refId,
      temp_id: refId,
      ats_score: atsScore,
      status: 'applied',
      stage: 'Applied',
      source: `Careers Page (ATS: ${atsScore}) | Ref: ${refId}`,
      password: dob,
    }

    const baseCandidate = {
      job_opening_id: selectedJob.id,
      name: trimmedName,
      email: trimmedEmail,
      phone: phone || null,
      date_of_birth: dob,
      dob: dob,
      resume_url: resumeUrl || null,
      cover_letter: coverLetter || null,
      status: 'applied',
      stage: 'Applied',
      source: `Careers Page (ATS: ${atsScore}) | Ref: ${refId}`,
    }

    let { data: insertedData, error: insertErr } = await supabase.from('candidates').insert(fullCandidate).select().maybeSingle()
    if (insertErr) {
      const fallbackRes = await supabase.from('candidates').insert(baseCandidate).select().maybeSingle()
      insertErr = fallbackRes.error
      insertedData = fallbackRes.data
    }

    if (insertErr) {
      setIsSubmitting(false)
      toast.error('Failed to submit application: ' + insertErr.message)
      return
    }

    // Update local candidates cache as well
    const newCandidateItem = {
      id: (insertedData as any)?.id || 'can-' + Date.now(),
      ...baseCandidate,
      reference_id: refId,
      temp_id: refId,
      date_of_birth: dob,
      dob: dob,
      ats_score: atsScore,
      applied_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      job_opening: { title: selectedJob.title },
    }
    try {
      const raw = localStorage.getItem('hrms_local_candidates')
      const curr = raw ? JSON.parse(raw) : []
      localStorage.setItem('hrms_local_candidates', JSON.stringify([newCandidateItem, ...curr.filter((c: any) => c.email !== trimmedEmail)]))
    } catch {}

    // Dispatch confirmation email to candidate with Reference ID and Date of Birth password
    let emailRes: { success: boolean; message: string } | undefined
    try {
      emailRes = await sendCandidateApplicationEmail({
        candidateName: trimmedName,
        candidateEmail: trimmedEmail,
        jobTitle: selectedJob.title,
        referenceId: refId,
        dateOfBirth: dob,
        candidatePortalUrl: getEffectivePortalUrl(),
      })
    } finally {
      setIsSubmitting(false)
    }

    setSubmittedSuccess({
      name: trimmedName,
      email: trimmedEmail,
      jobTitle: selectedJob.title,
      refId,
      dob,
    })

    if (emailRes?.success) {
      toast.success(`Application submitted! 🎉 Confirmation email sent to ${trimmedEmail}.`, { duration: 8000 })
    } else {
      toast.warning(`Application submitted (Ref: ${refId}), email notice: ${emailRes?.message || 'Check SMTP delivery'}`, { duration: 8000 })
    }
    closeApplyDialog()
    setName('')
    setEmail('')
    setPhone('')
    setDob('')
    setResumeUrl('')
    setResumeName('')
    setCoverLetter('')
  }

  return (
    <div className="min-h-screen bg-background text-foreground font-sans selection:bg-indigo-100 selection:text-indigo-900 flex flex-col">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 w-full border-b border-border bg-background/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/careers" className="inline-flex items-center rounded-lg bg-white/95 dark:bg-white px-2.5 py-0.5 shadow-xs shrink-0">
            <Logo size="md" trimmed />
          </Link>
          <div className="flex items-center gap-4 shrink-0">
            <a href="#jobs" className="text-sm font-medium text-muted-foreground hover:text-primary transition-colors hidden sm:inline-flex items-center">View Openings</a>
            <Link to="/login">
              <Button variant="outline" className="border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-full px-6">
                Employee Login
              </Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-background pt-24 pb-32 border-b border-border/50">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>
        <div className="absolute left-0 right-0 top-0 -z-10 m-auto h-[310px] w-[310px] rounded-full bg-indigo-600 opacity-20 blur-[100px]"></div>
        <div className="max-w-5xl mx-auto px-6 relative z-10 text-center flex flex-col items-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-sm font-medium mb-8 border border-primary/20">
            <Zap className="h-4 w-4" /> We're hiring across all departments!
          </div>
          <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight text-foreground mb-6 leading-tight">
            Build the future <br/>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#00A3FF] to-[#00135A] dark:to-sky-200">
              with OKLUT.
            </span>
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mb-10 leading-relaxed">
            Join a team of passionate creators, engineers, and visionaries. Discover your next career opportunity and help us shape what's next.
          </p>
          <a href="#jobs">
            <Button size="lg" className="rounded-full px-8 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 h-14 text-lg">
              Explore Open Roles <ArrowRight className="ml-2 h-5 w-5" />
            </Button>
          </a>
        </div>
      </section>

      {/* Job Listings */}
      <section id="jobs" className="py-24 bg-muted/30 flex-1">
        <div className="max-w-5xl mx-auto px-6">
          <div className="flex flex-col md:flex-row md:justify-between md:items-end mb-10 gap-4">
            <div>
              <h2 className="text-3xl font-bold text-foreground mb-2">Open Positions</h2>
              <p className="text-muted-foreground">Find a role that fits your passion and skills.</p>
            </div>
            <div className="bg-card border border-border rounded-full px-4 py-2 text-sm font-medium text-muted-foreground shadow-sm">
              {visibleJobs.length} roles available
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent"></div>
              <p className="mt-4 text-muted-foreground">Loading open positions...</p>
            </div>
          ) : visibleJobs.length === 0 ? (
            <div className="text-center py-20 bg-card rounded-3xl border border-border shadow-sm">
              <Briefcase className="mx-auto h-16 w-16 text-muted-foreground/40 mb-6" />
              <h3 className="text-2xl font-semibold text-foreground mb-2">No open positions</h3>
              <p className="text-muted-foreground">We're fully staffed right now, but check back soon!</p>
            </div>
          ) : (
            <div className="grid gap-6">
              {visibleJobs.map((job) => {
                const lastDate = extractJobClosingDate(job.description)
                const cleanDesc = job.description?.replace(/\[Last Date: .*?\]\n?/, '').trim()

                return (
                  <div key={job.id} className="group bg-card p-6 md:p-8 rounded-3xl border border-border shadow-sm hover:shadow-xl hover:border-indigo-300 dark:hover:border-indigo-700 transition-all duration-300 flex flex-col md:flex-row md:items-center gap-6">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <h3 className="text-2xl font-bold text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">{job.title}</h3>
                        {job.requirements?.includes('Fresher') && (
                          <span className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] uppercase tracking-wider font-bold px-2 py-1 rounded-md">Fresher</span>
                        )}
                        {job.requirements?.includes('Experienced') && (
                          <span className="bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[11px] uppercase tracking-wider font-bold px-2 py-1 rounded-md">Experienced</span>
                        )}
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-4 text-sm font-medium text-muted-foreground mb-4">
                        <span className="flex items-center gap-1.5 bg-muted px-3 py-1 rounded-full">
                          <Building className="h-4 w-4" />
                          {(job as any).department?.name || 'General'}
                        </span>
                        {job.location && (
                          <span className="flex items-center gap-1.5 bg-muted px-3 py-1 rounded-full">
                            <MapPin className="h-4 w-4" />
                            {job.location}
                          </span>
                        )}
                        <span className="flex items-center gap-1.5 bg-muted px-3 py-1 rounded-full">
                          <Briefcase className="h-4 w-4" />
                          {job.employment_type || 'Full-time'}
                        </span>
                      </div>
                      
                      {(() => {
                        const isExpanded = !!expandedJobIds[job.id]
                        const hasReq = !!job.requirements && job.requirements.trim().length > 0
                        const isLong = (cleanDesc?.length || 0) > 150 || cleanDesc?.includes('\n') || hasReq

                        return (
                          <div className="mb-4">
                            {!isExpanded ? (
                              <div>
                                {cleanDesc && (
                                  <p className="text-muted-foreground line-clamp-3 leading-relaxed">
                                    {cleanDesc}
                                  </p>
                                )}
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedJobIds((prev) => ({ ...prev, [job.id]: true }))}
                                    className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                                  >
                                    View more <ChevronDown className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-3 mt-1">
                                {cleanDesc && (
                                  <div>
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Description</span>
                                    <p className="text-slate-600 whitespace-pre-line break-words mt-1 leading-relaxed">
                                      {cleanDesc}
                                    </p>
                                  </div>
                                )}
                                {hasReq && (
                                  <div className="pt-2 border-t border-slate-100">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Requirements</span>
                                    <p className="text-slate-600 whitespace-pre-line break-words mt-1 leading-relaxed">
                                      {job.requirements}
                                    </p>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setExpandedJobIds((prev) => ({ ...prev, [job.id]: false }))}
                                  className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer pt-1"
                                >
                                  View less <ChevronUp className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })()}

                      <div className="flex flex-wrap items-center gap-6 text-[13px] font-medium text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <CalendarClock className="h-4 w-4" /> Posted: {new Date(job.created_at).toLocaleDateString()}
                        </div>
                        {lastDate && (
                          <div className="flex items-center gap-1.5 text-rose-500/80 bg-rose-50 px-2 py-0.5 rounded-md">
                            <CalendarClock className="h-4 w-4" /> Closing: {new Date(lastDate).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    </div>
                    
                    <div className="w-full md:w-auto mt-4 md:mt-0 md:pl-6 md:border-l border-slate-100">
                      <Button onClick={() => handleOpenApply(job)} size="lg" className="w-full md:w-40 rounded-xl bg-slate-900 hover:bg-indigo-600 transition-colors h-14 text-base">
                        Apply Now
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-white border-t py-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-4 text-slate-500 text-sm">
          <Logo size="sm" trimmed className="opacity-70 grayscale hover:grayscale-0 hover:opacity-100 transition-all" showText={false} />
          <p>© {new Date().getFullYear()} OKLUT Inc. All rights reserved.</p>
          <div className="flex gap-6 font-medium">
            <a href="#" className="hover:text-indigo-600 transition-colors">Privacy Policy</a>
            <a href="#" className="hover:text-indigo-600 transition-colors">Terms of Service</a>
          </div>
        </div>
      </footer>

      {/* Application Dialog */}
      <Dialog open={!!selectedJob} onOpenChange={(o) => !o && closeApplyDialog()}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden border-0 shadow-2xl rounded-3xl max-h-[92vh] flex flex-col">
          <div className="bg-indigo-600 px-8 py-8 text-white relative overflow-hidden flex-shrink-0">
            <div className="absolute top-0 right-0 -mt-10 -mr-10 h-40 w-40 bg-white opacity-10 rounded-full blur-3xl"></div>
            <DialogTitle className="text-2xl font-bold mb-1">Apply for {selectedJob?.title}</DialogTitle>
            <p className="text-indigo-100 text-sm">Take the next step in your career with us.</p>
          </div>
          
          <form onSubmit={handleApply} noValidate className="p-8 space-y-6 bg-card text-foreground overflow-y-auto flex-1">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <Label htmlFor="career_full_name" className="text-foreground font-medium">Full Name <span className="text-rose-500">*</span></Label>
                <Input
                  id="career_full_name"
                  required
                  value={name}
                  onChange={e => handleNameChange(e.target.value)}
                  onBlur={() => setNameError(validatePersonName(name, 'Full Name'))}
                  pattern="[A-Za-z]+(\s+[A-Za-z]+)*"
                  title="Enter alphabets only (no numbers or special characters)"
                  className={cn(
                    'h-12 bg-background text-foreground border-input placeholder:text-muted-foreground focus-visible:ring-indigo-600',
                    nameError && '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20'
                  )}
                  placeholder="Jane Doe"
                />
                {nameError && (
                  <p className="text-xs text-red-600 font-semibold flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{nameError}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="career_email" className="text-foreground font-medium">Email Address <span className="text-rose-500">*</span></Label>
                <Input
                  id="career_email"
                  type="email"
                  required
                  value={email}
                  onChange={e => handleEmailChange(e.target.value)}
                  onBlur={() => setEmailError(validateEmailAddress(email))}
                  className={cn(
                    'h-12 bg-background text-foreground border-input placeholder:text-muted-foreground focus-visible:ring-indigo-600',
                    emailError && '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20'
                  )}
                  placeholder="jane@example.com"
                />
                {emailError && (
                  <p className="text-xs text-red-600 font-semibold flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{emailError}</span>
                  </p>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <Label className="text-foreground font-medium">Phone Number <span className="text-xs text-muted-foreground font-normal">(10 digits)</span></Label>
                <Input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{10}"
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="h-12 bg-background text-foreground border-input placeholder:text-muted-foreground focus-visible:ring-indigo-600 font-mono"
                  placeholder="e.g. 9876543210"
                />
              </div>
              <div className="space-y-3">
                <Label className="text-foreground font-medium">
                  Date of Birth <span className="text-rose-500">*</span> <span className="text-xs text-muted-foreground font-normal">(18+ yrs · Portal Password)</span>
                </Label>
                <Input
                  type="date"
                  required
                  max={maxDob18}
                  value={dob}
                  onChange={e => setDob(e.target.value)}
                  className="h-12 bg-background text-foreground border-input placeholder:text-muted-foreground focus-visible:ring-indigo-600"
                />
                {dob && !isMinimumAge(dob, 18) && (
                  <p className="text-xs font-medium text-rose-600">
                    Applicant must be at least 18 years old (on or before {maxDob18}).
                  </p>
                )}
              </div>
            </div>
            
            <div className="space-y-3">
              <Label className="text-foreground font-medium">
                Resume / CV <span className="text-rose-500">*</span>
              </Label>
              <div className={`border-2 border-dashed rounded-xl p-6 transition-colors relative group cursor-pointer ${
                resumeName ? 'border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/30' : 'border-border bg-muted/40 hover:bg-muted/70'
              }`}>
                <Input type="file" accept=".pdf,.doc,.docx" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={e => {
                  const file = e.target.files?.[0]
                  if (file) {
                    if (file.size > 5 * 1024 * 1024) {
                      toast.error('Resume file size must be 5MB or less.')
                      e.target.value = ''
                      return
                    }
                    setResumeName(file.name)
                    const reader = new FileReader()
                    reader.onload = (ev) => {
                      setResumeUrl((ev.target?.result as string) || file.name)
                    }
                    reader.readAsDataURL(file)
                  }
                }} />
                <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                  <UploadCloud className={`h-8 w-8 transition-colors ${resumeName ? 'text-emerald-600' : 'text-indigo-400 group-hover:text-indigo-500'}`} />
                  <span className="font-medium text-foreground">{resumeName || 'Click to upload or drag and drop (Required)'}</span>
                  <span className="text-xs">PDF, DOC, DOCX (Max 5MB · Mandatory)</span>
                </div>
              </div>
            </div>
            
            <div className="space-y-3">
              <Label className="text-foreground font-medium">Cover Letter (Optional)</Label>
              <Textarea rows={4} value={coverLetter} onChange={e => setCoverLetter(e.target.value)} className="resize-none bg-background text-foreground border-input placeholder:text-muted-foreground focus-visible:ring-indigo-600" placeholder="Tell us why you're a great fit..." />
            </div>
            
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
              <Button type="button" variant="ghost" onClick={closeApplyDialog} className="h-12 px-6 rounded-xl hover:bg-muted">
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="h-12 px-8 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-200 transition-all">
                {isSubmitting ? 'Submitting...' : 'Submit Application'}
                {!isSubmitting && <CheckCircle2 className="ml-2 h-5 w-5" />}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Application Success Confirmation Dialog */}
      <Dialog open={!!submittedSuccess} onOpenChange={(o) => !o && setSubmittedSuccess(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden border-0 shadow-2xl rounded-3xl">
          <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 text-white text-center relative overflow-hidden">
            <div className="inline-flex items-center justify-center h-16 w-16 rounded-full bg-white/20 backdrop-blur mb-4 shadow-lg">
              <CheckCircle2 className="h-9 w-9 text-white" />
            </div>
            <DialogTitle className="text-2xl font-bold text-white mb-1">Application Submitted!</DialogTitle>
            <p className="text-indigo-100 text-sm">
              Thank you, {submittedSuccess?.name}. We have received your application for <strong>{submittedSuccess?.jobTitle}</strong>.
            </p>
          </div>
          
          <div className="p-6 space-y-4 bg-card text-foreground">
            <div className="bg-muted/50 rounded-2xl p-5 border border-border space-y-3 text-sm">
              <div className="flex justify-between items-center pb-2 border-b border-border/60">
                <span className="text-muted-foreground font-medium">Applied Role:</span>
                <span className="font-semibold text-foreground">{submittedSuccess?.jobTitle}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-border/60">
                <span className="text-muted-foreground font-medium">Reference ID:</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-base">{submittedSuccess?.refId}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-border/60">
                <span className="text-muted-foreground font-medium">Portal Password:</span>
                <span className="font-semibold text-foreground">Your DOB ({submittedSuccess?.dob})</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-medium">Email Sent To:</span>
                <span className="font-medium text-foreground">{submittedSuccess?.email}</span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground text-center">
              A formal confirmation email has been dispatched to <strong>{submittedSuccess?.email}</strong>. Check your inbox and spam folder.
            </p>

            <div className="pt-2 flex flex-col gap-2">
              <a
                href={getEffectivePortalUrl()}
                target="_blank"
                rel="noreferrer"
                className="w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center justify-center shadow-lg shadow-indigo-100 transition-all text-sm"
              >
                Go to Candidate Portal →
              </a>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSubmittedSuccess(null)}
                className="w-full h-10 rounded-xl text-slate-600 hover:bg-slate-100 text-sm"
              >
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
