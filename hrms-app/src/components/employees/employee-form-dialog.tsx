import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, User, PhoneCall, Home, MapPin, Briefcase, DollarSign, CheckSquare, Square, AlertCircle } from 'lucide-react'
import {
  validateCity,
  validateState,
  validateCountry,
  validatePostalCode,
  sanitizePersonNameInput,
  validatePersonName,
} from '@/lib/addressValidation'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useDepartments, useDesignations, useEmployees, useCreateEmployee, useUpdateEmployee } from '@/hooks/use-queries'
import { useAuth } from '@/features/auth/auth-context'
import type { Employee } from '@/lib/database.types'
import { toDateInput } from '@/lib/format'

interface EmployeeFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  employee?: Employee | null
  initialValues?: Record<string, any> | null
}

const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship', 'Probation']
const GENDERS = ['Male', 'Female', 'Other']
const MARITAL_STATUS = ['Single', 'Married', 'Divorced', 'Widowed']
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const RELATIONSHIPS = ['Father', 'Mother', 'Spouse', 'Guardian', 'Brother', 'Sister', 'Son', 'Daughter', 'Friend', 'Other']

export function EmployeeFormDialog({ open, onOpenChange, employee, initialValues }: EmployeeFormDialogProps) {
  const { isAdmin } = useAuth()
  const { data: departments = [] } = useDepartments()
  const { data: designations = [] } = useDesignations()
  const { data: allEmployees = [] } = useEmployees()
  const createEmployee = useCreateEmployee()
  const updateEmployee = useUpdateEmployee(employee?.id ?? '')

  const [sameAsCurrent, setSameAsCurrent] = useState(false)

  const [form, setForm] = useState({
    employee_code: '',
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    gender: '',
    date_of_birth: '',
    marital_status: '',
    blood_group: '',
    // Guardian / Emergency Contact
    emergency_contact_name: '',
    emergency_contact_relation: '',
    emergency_contact_phone: '',
    // Current Address
    current_address: '',
    current_city: '',
    current_state: '',
    current_country: 'India',
    current_postal_code: '',
    // Permanent Address
    permanent_address: '',
    permanent_city: '',
    permanent_state: '',
    permanent_country: 'India',
    permanent_postal_code: '',
    branch: '',
    joining_date: '',
    employment_type: 'Full-time',
    department_id: '',
    designation_id: '',
    manager_id: '',
    status: 'Active',
    basic_salary: '',
    hra: '',
    allowances: '',
    bonus: '',
    password: '',
  })
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) {
      setError(null)
      setFieldErrors({})
      if (employee) {
        const curAddr = employee.current_address || employee.address || ''
        const curCity = employee.current_city || employee.city || ''
        const curState = employee.current_state || employee.state || ''
        const curCountry = employee.current_country || employee.country || 'India'
        const curZip = employee.current_postal_code || employee.postal_code || ''

        const permAddr = employee.permanent_address || curAddr
        const permCity = employee.permanent_city || curCity
        const permState = employee.permanent_state || curState
        const permCountry = employee.permanent_country || curCountry
        const permZip = employee.permanent_postal_code || curZip

        const isSame =
          curAddr !== '' &&
          curAddr === permAddr &&
          curCity === permCity &&
          curState === permState &&
          curZip === permZip

        setSameAsCurrent(isSame)

        setForm({
          employee_code: employee.employee_code ?? '',
          first_name: employee.first_name ?? '',
          last_name: employee.last_name ?? '',
          email: employee.email ?? '',
          phone: employee.phone ?? '',
          gender: employee.gender ?? '',
          date_of_birth: toDateInput(employee.date_of_birth),
          marital_status: employee.marital_status ?? '',
          blood_group: employee.blood_group ?? '',
          // Emergency contact
          emergency_contact_name: employee.emergency_contact_name || employee.guardian_name || '',
          emergency_contact_relation: employee.emergency_contact_relation || employee.guardian_relation || '',
          emergency_contact_phone: employee.emergency_contact_phone || employee.emergency_contact || employee.guardian_phone || '',
          // Current address
          current_address: curAddr,
          current_city: curCity,
          current_state: curState,
          current_country: curCountry,
          current_postal_code: curZip,
          // Permanent address
          permanent_address: permAddr,
          permanent_city: permCity,
          permanent_state: permState,
          permanent_country: permCountry,
          permanent_postal_code: permZip,
          branch: employee.branch ?? '',
          joining_date: toDateInput(employee.joining_date),
          employment_type: employee.employment_type ?? 'Full-time',
          department_id: employee.department_id ?? '',
          designation_id: employee.designation_id ?? '',
          manager_id: employee.manager_id ?? '',
          status: employee.status ?? 'Active',
          basic_salary: '',
          hra: '',
          allowances: '',
          bonus: '',
          password: '',
        })
      } else if (initialValues) {
        setSameAsCurrent(false)
        const nameParts = (initialValues.name || '').trim().split(/\s+/)
        const fName = sanitizePersonNameInput(initialValues.first_name || nameParts[0] || '').trim()
        const lName = sanitizePersonNameInput(
          initialValues.last_name || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '')
        ).trim()

        // Auto-match designation or department if available
        let matchedDesigId = initialValues.designation_id || ''
        if (!matchedDesigId && initialValues.role) {
          const matched = designations.find((d) => d.name?.toLowerCase() === initialValues.role?.toLowerCase())
          if (matched) matchedDesigId = matched.id
        }

        setForm({
          employee_code: initialValues.employee_code || initialValues.code || '',
          first_name: fName,
          last_name: lName,
          email: initialValues.email || '',
          phone: initialValues.phone || '',
          gender: initialValues.gender || '',
          date_of_birth: toDateInput(initialValues.date_of_birth || initialValues.dob) || '',
          marital_status: '',
          blood_group: '',
          emergency_contact_name: '',
          emergency_contact_relation: '',
          emergency_contact_phone: '',
          current_address: '',
          current_city: '',
          current_state: '',
          current_country: 'India',
          current_postal_code: '',
          permanent_address: '',
          permanent_city: '',
          permanent_state: '',
          permanent_country: 'India',
          permanent_postal_code: '',
          branch: '',
          joining_date: toDateInput(initialValues.joining_date) || new Date().toISOString().slice(0, 10),
          employment_type: initialValues.employment_type || 'Full-time',
          department_id: initialValues.department_id || initialValues.deptId || '',
          designation_id: matchedDesigId,
          manager_id: '',
          status: 'Active',
          basic_salary: initialValues.basic_salary || initialValues.salary || '',
          hra: '',
          allowances: '',
          bonus: '',
          password: '',
        })
      } else {
        setSameAsCurrent(false)
        setForm({
          employee_code: '',
          first_name: '',
          last_name: '',
          email: '',
          phone: '',
          gender: '',
          date_of_birth: '',
          marital_status: '',
          blood_group: '',
          emergency_contact_name: '',
          emergency_contact_relation: '',
          emergency_contact_phone: '',
          current_address: '',
          current_city: '',
          current_state: '',
          current_country: 'India',
          current_postal_code: '',
          permanent_address: '',
          permanent_city: '',
          permanent_state: '',
          permanent_country: 'India',
          permanent_postal_code: '',
          branch: '',
          joining_date: new Date().toISOString().slice(0, 10),
          employment_type: 'Full-time',
          department_id: '',
          designation_id: '',
          manager_id: '',
          status: 'Active',
          basic_salary: '',
          hra: '',
          allowances: '',
          bonus: '',
          password: '',
        })
      }
    }
  }, [open, employee, initialValues, designations])

  const validateField = (key: string, value: string): string | null => {
    if (key === 'first_name') return validatePersonName(value, 'First name')
    if (key === 'last_name') return validatePersonName(value, 'Last name')
    if (key === 'current_city' || key === 'permanent_city') return validateCity(value)
    if (key === 'current_state' || key === 'permanent_state') return validateState(value)
    if (key === 'current_country' || key === 'permanent_country') return validateCountry(value)
    if (key === 'current_postal_code' || key === 'permanent_postal_code') return validatePostalCode(value)
    return null
  }

  const handleNameChange = (key: 'first_name' | 'last_name', rawValue: string) => {
    const label = key === 'first_name' ? 'First name' : 'Last name'
    const hasDisallowed = /[^A-Za-z\s]/.test(rawValue)
    const sanitized = sanitizePersonNameInput(rawValue)

    setForm((f) => ({ ...f, [key]: sanitized }))
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (hasDisallowed) {
        next[key] = `${label} accepts alphabets only (numbers and special characters are not allowed).`
      } else {
        delete next[key]
      }
      return next
    })
  }

  const set = <K extends keyof typeof form>(key: K, value: string) => {
    setForm((f) => {
      const next = { ...f, [key]: value }
      if (sameAsCurrent) {
        if (key === 'current_address') next.permanent_address = value
        if (key === 'current_city') next.permanent_city = value
        if (key === 'current_state') next.permanent_state = value
        if (key === 'current_country') next.permanent_country = value
        if (key === 'current_postal_code') next.permanent_postal_code = value
      }
      return next
    })

    const err = validateField(key as string, value)
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (err) next[key as string] = err
      else delete next[key as string]

      if (sameAsCurrent) {
        if (key === 'current_city') {
          if (err) next.permanent_city = err
          else delete next.permanent_city
        }
        if (key === 'current_state') {
          if (err) next.permanent_state = err
          else delete next.permanent_state
        }
        if (key === 'current_country') {
          if (err) next.permanent_country = err
          else delete next.permanent_country
        }
        if (key === 'current_postal_code') {
          if (err) next.permanent_postal_code = err
          else delete next.permanent_postal_code
        }
      }
      return next
    })
  }

  const handleBlur = (key: string, value: string) => {
    const err = validateField(key, value)
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (err) next[key] = err
      else delete next[key]
      return next
    })
  }

  const handleToggleSameAddress = (checked: boolean) => {
    setSameAsCurrent(checked)
    if (checked) {
      setForm((f) => ({
        ...f,
        permanent_address: f.current_address,
        permanent_city: f.current_city,
        permanent_state: f.current_state,
        permanent_country: f.current_country,
        permanent_postal_code: f.current_postal_code,
      }))
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next.permanent_city
        delete next.permanent_state
        delete next.permanent_country
        delete next.permanent_postal_code
        if (prev.current_city) next.permanent_city = prev.current_city
        if (prev.current_state) next.permanent_state = prev.current_state
        if (prev.current_country) next.permanent_country = prev.current_country
        if (prev.current_postal_code) next.permanent_postal_code = prev.current_postal_code
        return next
      })
    }
  }

  const num = (v: string) => (v ? Number(v) : undefined)

  const submitting = createEmployee.isPending || updateEmployee.isPending

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Mandatory field validation
    if (!form.first_name.trim() || !form.last_name.trim() || !form.joining_date) {
      const msg = 'First name, last name and joining date are required.'
      const fnErr = validatePersonName(form.first_name, 'First name')
      const lnErr = validatePersonName(form.last_name, 'Last name')
      if (fnErr || lnErr) {
        setFieldErrors((prev) => ({
          ...prev,
          ...(fnErr ? { first_name: fnErr } : {}),
          ...(lnErr ? { last_name: lnErr } : {}),
        }))
      }
      setError(msg)
      toast.error(msg)
      return
    }
    const firstNameErr = validatePersonName(form.first_name, 'First name')
    const lastNameErr = validatePersonName(form.last_name, 'Last name')
    if (firstNameErr || lastNameErr) {
      const msg = firstNameErr || lastNameErr || 'First name and last name must contain only alphabets.'
      setFieldErrors((prev) => ({
        ...prev,
        ...(firstNameErr ? { first_name: firstNameErr } : {}),
        ...(lastNameErr ? { last_name: lastNameErr } : {}),
      }))
      setError(msg)
      toast.error(msg)
      return
    }
    if (form.date_of_birth) {
      const now = new Date()
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const adultCutoff = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate())
      const maxAdultDob = `${adultCutoff.getFullYear()}-${String(adultCutoff.getMonth() + 1).padStart(2, '0')}-${String(adultCutoff.getDate()).padStart(2, '0')}`
      if (form.date_of_birth >= todayStr) {
        const msg = 'Date of birth cannot be today or a future date.'
        setError(msg)
        toast.error(msg)
        return
      }
      if (form.date_of_birth > maxAdultDob) {
        const msg = 'Employee must be at least 18 years old.'
        setError(msg)
        toast.error(msg)
        return
      }
    }
    if (!form.email.trim()) {
      const msg = 'Email address is required. It is used as a unique login key for this employee.'
      setError(msg)
      toast.error(msg)
      return
    }
    if (!form.phone.trim()) {
      const msg = 'Phone number is required. It serves as a secondary unique identifier to distinguish employees with the same name.'
      setError(msg)
      toast.error(msg)
      return
    }
    // Basic email format check
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    // Basic phone format check (at least 7 digits)
    if (!/^[+\d][\d\s\-().]{6,}$/.test(form.phone.trim())) {
      setError('Please enter a valid phone number (e.g. +91 98765 43210).')
      return
    }

    // Password validation (MANDATORY for new employees)
    if (!employee && !form.password.trim()) {
      setError('Login password is required to generate the employee portal credentials.')
      return
    }
    if (form.password.trim() && form.password.trim().length < 6) {
      setError('Login password must be at least 6 characters long.')
      return
    }

    // Validate employee_code uniqueness if entered manually
    if (form.employee_code.trim()) {
      const codeTrimmed = form.employee_code.trim().toUpperCase()
      const duplicate = allEmployees.find(
        (e) => e.employee_code && e.employee_code.toUpperCase() === codeTrimmed && e.id !== employee?.id
      )
      if (duplicate) {
        setError(`Employee ID "${form.employee_code.trim()}" is already assigned to ${duplicate.first_name} ${duplicate.last_name}. Please choose a unique Employee ID.`)
        return
      }
    }

    // Address fields validation
    const addrErrors: Record<string, string> = {}
    const cCityErr = validateCity(form.current_city)
    if (cCityErr) addrErrors.current_city = cCityErr
    const cStateErr = validateState(form.current_state)
    if (cStateErr) addrErrors.current_state = cStateErr
    const cCountryErr = validateCountry(form.current_country)
    if (cCountryErr) addrErrors.current_country = cCountryErr
    const cPostalErr = validatePostalCode(form.current_postal_code)
    if (cPostalErr) addrErrors.current_postal_code = cPostalErr

    if (!sameAsCurrent) {
      const pCityErr = validateCity(form.permanent_city)
      if (pCityErr) addrErrors.permanent_city = pCityErr
      const pStateErr = validateState(form.permanent_state)
      if (pStateErr) addrErrors.permanent_state = pStateErr
      const pCountryErr = validateCountry(form.permanent_country)
      if (pCountryErr) addrErrors.permanent_country = pCountryErr
      const pPostalErr = validatePostalCode(form.permanent_postal_code)
      if (pPostalErr) addrErrors.permanent_postal_code = pPostalErr
    }

    if (Object.keys(addrErrors).length > 0) {
      setFieldErrors((prev) => ({ ...prev, ...addrErrors }))
      setError(Object.values(addrErrors)[0])
      return
    }

    const payload = {
      employee_code: form.employee_code.trim() || undefined,
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
      phone: form.phone ?? '',
      gender: form.gender || undefined,
      date_of_birth: form.date_of_birth || undefined,
      marital_status: form.marital_status || undefined,
      blood_group: form.blood_group || undefined,
      // Guardian / Emergency contact
      emergency_contact_name: form.emergency_contact_name || undefined,
      emergency_contact_relation: form.emergency_contact_relation || undefined,
      emergency_contact_phone: form.emergency_contact_phone || undefined,
      emergency_contact: form.emergency_contact_phone || undefined,
      guardian_name: form.emergency_contact_name || undefined,
      guardian_relation: form.emergency_contact_relation || undefined,
      guardian_phone: form.emergency_contact_phone || undefined,
      // Current address
      current_address: form.current_address || undefined,
      current_city: form.current_city || undefined,
      current_state: form.current_state || undefined,
      current_country: form.current_country || undefined,
      current_postal_code: form.current_postal_code || undefined,
      // Fallback address fields for backward compatibility
      address: form.current_address || undefined,
      city: form.current_city || undefined,
      state: form.current_state || undefined,
      country: form.current_country || undefined,
      postal_code: form.current_postal_code || undefined,
      // Permanent address
      permanent_address: (sameAsCurrent ? form.current_address : form.permanent_address) || undefined,
      permanent_city: (sameAsCurrent ? form.current_city : form.permanent_city) || undefined,
      permanent_state: (sameAsCurrent ? form.current_state : form.permanent_state) || undefined,
      permanent_country: (sameAsCurrent ? form.current_country : form.permanent_country) || undefined,
      permanent_postal_code: (sameAsCurrent ? form.current_postal_code : form.permanent_postal_code) || undefined,
      branch: form.branch || undefined,
      joining_date: form.joining_date,
      employment_type: form.employment_type || undefined,
      department_id: form.department_id || undefined,
      designation_id: form.designation_id || undefined,
      manager_id: form.manager_id || undefined,
      status: form.status || 'Active',
      basic_salary: num(form.basic_salary),
      hra: num(form.hra),
      allowances: num(form.allowances),
      bonus: num(form.bonus),
      password: form.password || undefined,
    }

    try {
      if (employee) {
        await updateEmployee.mutateAsync(payload)
      } else {
        await createEmployee.mutateAsync(payload)
      }
      onOpenChange(false)
    } catch {
      /* toast handled by hook */
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{employee ? 'Edit Employee' : 'Add New Employee'}</DialogTitle>
          <DialogDescription>
            {employee
              ? 'Update the employee ID, personal details, contact info, and employment information.'
              : 'Fill in the details below. You can enter a custom Employee ID (e.g. OKL-ENG-2026-001 or EMP-001) or leave it blank to auto-generate. Email and Phone are mandatory unique identifiers.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {/* 1. Personal Details */}
          <div className="space-y-4 rounded-lg border p-4 bg-muted/10">
            <h3 className="text-sm font-semibold flex items-center justify-between text-slate-900">
              <span className="flex items-center gap-2">
                <User className="h-4 w-4 text-indigo-600" /> Identity & Personal Details
              </span>
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2 bg-indigo-50/60 p-3.5 rounded-lg border border-indigo-100">
                <Label htmlFor="emp_code_input" className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 text-sm">Employee ID / Code</span>
                  <span className="text-xs text-indigo-700 font-medium">
                    {employee ? 'Editable manually by HR' : 'Enter manual ID or leave blank to auto-generate'}
                  </span>
                </Label>
                <Input
                  id="emp_code_input"
                  value={form.employee_code}
                  onChange={(e) => set('employee_code', e.target.value)}
                  placeholder="e.g. OKL-ENG-2026-001, EMP-001, OK-IND-001"
                  className="font-mono bg-white text-sm font-medium tracking-wide mt-1.5"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Manual ID reflects across Employee Directory, Profile, Attendance, Payroll, Projects, Tasks, and Reports.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="first_name_input">First name *</Label>
                <Input
                  id="first_name_input"
                  value={form.first_name}
                  onChange={(e) => handleNameChange('first_name', e.target.value)}
                  onBlur={(e) => handleBlur('first_name', e.target.value)}
                  pattern="[A-Za-z]+(\s+[A-Za-z]+)*"
                  title="Enter alphabets only (no numbers or special characters)"
                  className={cn(fieldErrors.first_name ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="Jane"
                  required
                />
                {fieldErrors.first_name && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.first_name}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="last_name_input">Last name *</Label>
                <Input
                  id="last_name_input"
                  value={form.last_name}
                  onChange={(e) => handleNameChange('last_name', e.target.value)}
                  onBlur={(e) => handleBlur('last_name', e.target.value)}
                  pattern="[A-Za-z]+(\s+[A-Za-z]+)*"
                  title="Enter alphabets only (no numbers or special characters)"
                  className={cn(fieldErrors.last_name ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="Doe"
                  required
                />
                {fieldErrors.last_name && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.last_name}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Email address <span className="text-destructive">*</span></Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                  placeholder="jane.doe@oklut.com"
                  required
                />
                <p className="text-xs text-muted-foreground">Must be unique — used as the login key.</p>
              </div>
              <div className="space-y-2">
                <Label>Personal Phone <span className="text-destructive">*</span> <span className="text-xs text-muted-foreground font-normal">(10 digits)</span></Label>
                <Input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{10}"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="e.g. 9876543210"
                  required
                />
                <p className="text-xs text-muted-foreground">Must be unique — distinguishes employees with identical names.</p>
              </div>
              <div className="space-y-2">
                <Label>Gender</Label>
                <Select value={form.gender || undefined} onValueChange={(v) => set('gender', v)}>
                  <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                  <SelectContent>
                    {GENDERS.map((g) => (
                      <SelectItem key={g} value={g}>{g}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Date of birth</Label>
                <Input
                  type="date"
                  max={(() => {
                    const now = new Date()
                    const cutoff = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate())
                    return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`
                  })()}
                  value={form.date_of_birth}
                  onChange={(e) => set('date_of_birth', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Marital status</Label>
                <Select value={form.marital_status || undefined} onValueChange={(v) => set('marital_status', v)}>
                  <SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>
                    {MARITAL_STATUS.map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Blood group</Label>
                <Select value={form.blood_group || undefined} onValueChange={(v) => set('blood_group', v)}>
                  <SelectTrigger><SelectValue placeholder="Select blood group" /></SelectTrigger>
                  <SelectContent>
                    {BLOOD_GROUPS.map((b) => (
                      <SelectItem key={b} value={b}>{b}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* 2. Guardian & Emergency Contact */}
          <div className="space-y-4 rounded-lg border border-amber-200 bg-amber-50/30 p-4">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2 text-amber-900">
                <PhoneCall className="h-4 w-4 text-amber-600" /> Guardian / Emergency Contact Details
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Primary contact person in case of medical or workplace emergencies.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3 items-end">
              <div className="space-y-2">
                <Label htmlFor="ec_name">Guardian / Contact Name</Label>
                <Input
                  id="ec_name"
                  value={form.emergency_contact_name}
                  onChange={(e) => set('emergency_contact_name', e.target.value)}
                  placeholder="e.g. Ramesh Sharma"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ec_relation">Relationship</Label>
                <Select
                  value={form.emergency_contact_relation || undefined}
                  onValueChange={(v) => set('emergency_contact_relation', v)}
                >
                  <SelectTrigger id="ec_relation">
                    <SelectValue placeholder="Select relationship" />
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIPS.map((rel) => (
                      <SelectItem key={rel} value={rel}>{rel}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ec_phone" className="block truncate">Emergency Contact * <span className="text-xs text-muted-foreground font-normal">(10 digits)</span></Label>
                <Input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{10}"
                  id="ec_phone"
                  value={form.emergency_contact_phone}
                  onChange={(e) => set('emergency_contact_phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="e.g. 9876500000"
                />
              </div>
            </div>
          </div>

          {/* 3. Current Address */}
          <div className="space-y-4 rounded-lg border p-4 bg-muted/10">
            <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
              <Home className="h-4 w-4 text-blue-600" /> Current Address
            </h3>
            <div className="space-y-2">
              <Label>Street Address</Label>
              <Textarea
                value={form.current_address}
                onChange={(e) => set('current_address', e.target.value)}
                placeholder="House/Flat No., Building, Street, Area"
                rows={2}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-2">
                <Label>City</Label>
                <Input
                  value={form.current_city}
                  onChange={(e) => set('current_city', e.target.value)}
                  onBlur={(e) => handleBlur('current_city', e.target.value)}
                  className={cn(fieldErrors.current_city ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="e.g. Noida"
                />
                {fieldErrors.current_city && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.current_city}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>State</Label>
                <Input
                  value={form.current_state}
                  onChange={(e) => set('current_state', e.target.value)}
                  onBlur={(e) => handleBlur('current_state', e.target.value)}
                  className={cn(fieldErrors.current_state ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="e.g. Uttar Pradesh"
                />
                {fieldErrors.current_state && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.current_state}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Country</Label>
                <Input
                  value={form.current_country}
                  onChange={(e) => set('current_country', e.target.value)}
                  onBlur={(e) => handleBlur('current_country', e.target.value)}
                  className={cn(fieldErrors.current_country ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="India"
                />
                {fieldErrors.current_country && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.current_country}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Postal code</Label>
                <Input
                  value={form.current_postal_code}
                  onChange={(e) => set('current_postal_code', e.target.value)}
                  onBlur={(e) => handleBlur('current_postal_code', e.target.value)}
                  className={cn(fieldErrors.current_postal_code ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="201301"
                />
                {fieldErrors.current_postal_code && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.current_postal_code}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 4. Permanent Address */}
          <div className="space-y-4 rounded-lg border p-4 bg-muted/10">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                <MapPin className="h-4 w-4 text-emerald-600" /> Permanent Address
              </h3>
              <button
                type="button"
                onClick={() => handleToggleSameAddress(!sameAsCurrent)}
                className="flex items-center gap-2 text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
              >
                {sameAsCurrent ? <CheckSquare className="h-4 w-4 text-indigo-600" /> : <Square className="h-4 w-4 text-slate-400" />}
                Same as Current Address
              </button>
            </div>

            <div className="space-y-2">
              <Label>Street Address</Label>
              <Textarea
                value={form.permanent_address}
                onChange={(e) => set('permanent_address', e.target.value)}
                placeholder="House/Flat No., Building, Street, Area"
                rows={2}
                disabled={sameAsCurrent}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-2">
                <Label>City</Label>
                <Input
                  value={form.permanent_city}
                  onChange={(e) => set('permanent_city', e.target.value)}
                  onBlur={(e) => handleBlur('permanent_city', e.target.value)}
                  className={cn(fieldErrors.permanent_city ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="e.g. Jaipur"
                  disabled={sameAsCurrent}
                />
                {!sameAsCurrent && fieldErrors.permanent_city && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.permanent_city}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>State</Label>
                <Input
                  value={form.permanent_state}
                  onChange={(e) => set('permanent_state', e.target.value)}
                  onBlur={(e) => handleBlur('permanent_state', e.target.value)}
                  className={cn(fieldErrors.permanent_state ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="e.g. Rajasthan"
                  disabled={sameAsCurrent}
                />
                {!sameAsCurrent && fieldErrors.permanent_state && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.permanent_state}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Country</Label>
                <Input
                  value={form.permanent_country}
                  onChange={(e) => set('permanent_country', e.target.value)}
                  onBlur={(e) => handleBlur('permanent_country', e.target.value)}
                  className={cn(fieldErrors.permanent_country ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="India"
                  disabled={sameAsCurrent}
                />
                {!sameAsCurrent && fieldErrors.permanent_country && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.permanent_country}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Postal code</Label>
                <Input
                  value={form.permanent_postal_code}
                  onChange={(e) => set('permanent_postal_code', e.target.value)}
                  onBlur={(e) => handleBlur('permanent_postal_code', e.target.value)}
                  className={cn(fieldErrors.permanent_postal_code ? '!border-red-500 !ring-red-500 !ring-1 !focus-visible:ring-red-500 bg-red-50/20' : '')}
                  placeholder="302006"
                  disabled={sameAsCurrent}
                />
                {!sameAsCurrent && fieldErrors.permanent_postal_code && (
                  <p className="text-xs text-red-600 font-semibold mt-1 flex items-center gap-1 animate-in fade-in">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    <span>{fieldErrors.permanent_postal_code}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 5. Employment & Branch */}
          <div className="space-y-4 rounded-lg border p-4 bg-muted/10">
            <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
              <Briefcase className="h-4 w-4 text-indigo-600" /> Employment & Organization
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Joining date *</Label>
                <Input type="date" value={form.joining_date} onChange={(e) => set('joining_date', e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Employment type</Label>
                <Select value={form.employment_type} onValueChange={(v) => set('employment_type', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Department</Label>
                <Select value={form.department_id || undefined} onValueChange={(v) => set('department_id', v)}>
                  <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Designation</Label>
                <Select value={form.designation_id || undefined} onValueChange={(v) => set('designation_id', v)}>
                  <SelectTrigger><SelectValue placeholder="Select designation" /></SelectTrigger>
                  <SelectContent>
                    {designations.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                        {d.department ? ` (${d.department.name})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Manager</Label>
                <Select value={form.manager_id || undefined} onValueChange={(v) => set('manager_id', v)}>
                  <SelectTrigger><SelectValue placeholder="Select manager" /></SelectTrigger>
                  <SelectContent>
                    {allEmployees
                      .filter((e) => e.id !== employee?.id)
                      .map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.first_name} {e.last_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => set('status', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['Active', 'Inactive', 'On Leave', 'Terminated'].map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Branch / Office Location</Label>
                <Input value={form.branch} onChange={(e) => set('branch', e.target.value)} placeholder="Main Branch (HQ)" />
              </div>
            </div>
          </div>

          {/* 6. Compensation (Admin only) */}
          {isAdmin && (
            <div className="space-y-4 rounded-lg border p-4 bg-muted/10">
              <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                <DollarSign className="h-4 w-4 text-emerald-600" /> Compensation Details
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Basic salary</Label>
                  <Input type="number" value={form.basic_salary} onChange={(e) => set('basic_salary', e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-2">
                  <Label>HRA</Label>
                  <Input type="number" value={form.hra} onChange={(e) => set('hra', e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-2">
                  <Label>Allowances</Label>
                  <Input type="number" value={form.allowances} onChange={(e) => set('allowances', e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-2">
                  <Label>Bonus</Label>
                  <Input type="number" value={form.bonus} onChange={(e) => set('bonus', e.target.value)} placeholder="0" />
                </div>
              </div>
            </div>
          )}

          {/* 7. Portal Login Credentials (Mandatory for new employee) */}
          <div className="space-y-4 rounded-lg border border-indigo-200 bg-indigo-50/30 p-4">
            <h3 className="text-sm font-semibold flex items-center gap-2 text-indigo-950">
              <User className="h-4 w-4 text-indigo-600" /> Portal Login Credentials
            </h3>
            <div className="space-y-2">
              <Label htmlFor="emp_password">
                {employee ? 'Reset Portal Password (optional)' : 'Portal Login Password'} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="emp_password"
                type="password"
                value={form.password}
                onChange={(e) => set('password', e.target.value)}
                placeholder={employee ? 'Leave blank to keep existing password' : 'Enter portal login password (min. 6 characters, e.g. Krishna8*)'}
                required={!employee}
              />
              <p className="text-xs text-muted-foreground">
                {employee
                  ? 'Enter a new password if you wish to reset this employee’s portal login credentials.'
                  : 'Mandatory: The employee will use their email address and this password to log into the HRMS portal.'}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {employee ? 'Save changes' : 'Create employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

