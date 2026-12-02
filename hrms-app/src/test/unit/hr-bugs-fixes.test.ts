import { describe, it, expect, beforeEach, vi } from 'vitest'
import { validateBankIFSCMatch, findDuplicateKycDocument, registerKycDocument } from '@/lib/api/bankDetails'
import { getEmployeeCategory } from '@/lib/api/performanceAssessment'
import { parseStructuredAssetQrText, extractExactCodeSequence, extractEmployeeNumber } from '@/lib/barcode'
import { isVideoFile, detectDocumentFormatFromFile, DOCUMENT_FORMAT_TYPES, GENERAL_DOC_NAMES } from '@/lib/api/projectDocuments'
import { submitVehicleParkingRequest } from '@/lib/api/parking'
import { fetchNotifications, fetchTasks, fetchPayroll } from '@/lib/api/core'
import { buildPayrollTemplateSheetData, parsePayrollExcel } from '@/lib/payroll-excel'
import { buildExportSheetData } from '@/lib/export'
import writeXlsxFile from 'write-excel-file/universal'
import readXlsxFile from 'read-excel-file/universal'
import { sanitizePersonNameInput, validatePersonName, validateEmailAddress } from '@/lib/addressValidation'
import { createEmployee, updateEmployee } from '@/lib/api/employees'
import { supabase } from '@/lib/supabase'

describe('HR Bug Fixes Regression Suite', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  describe('Banking Details — IFSC & Duplicate KYC Validation', () => {
    it('rejects mismatched bank and IFSC code such as State Bank of India with INRN0003605', () => {
      const res = validateBankIFSCMatch('State Bank of India (SBI)', 'INRN0003605')
      expect(res.valid).toBe(false)
      expect(res.reason).toContain('does not match selected bank')
    })

    it('accepts valid matching SBI IFSC code', () => {
      const res = validateBankIFSCMatch('State Bank of India (SBI)', 'SBIN0004521')
      expect(res.valid).toBe(true)
      expect(res.detectedBank).toBe('State Bank of India (SBI)')
    })

    it('detects duplicate KYC documents uploaded across employees', () => {
      registerKycDocument({
        key: 'file:pan_card.pdf:2048',
        fileName: 'pan_card.pdf',
        fileSize: 2048,
        employeeId: 'emp-1',
        employeeName: 'Alice',
      })

      const dupCheck = findDuplicateKycDocument('pan_card.pdf', [], 'emp-2', 2048)
      expect(dupCheck.duplicate).toBe(true)
      expect(dupCheck.matchedEmployeeName).toBe('Alice')

      const selfUpdate = findDuplicateKycDocument('pan_card.pdf', [], 'emp-1', 2048)
      expect(selfUpdate.duplicate).toBe(false)
    })
  })

  describe('Performance — IT vs Non-IT Sector Classification', () => {
    it('does not misclassify Recruitment or Audit departments as IT due to substring match', () => {
      expect(
        getEmployeeCategory({
          first_name: 'ch',
          last_name: 'Harika',
          department: { name: 'Recruitment' },
          designation: { name: 'Talent Executive' },
        })
      ).toBe('NON_IT')

      expect(
        getEmployeeCategory({
          department: { name: 'Audit & Compliance' },
          designation: { name: 'Internal Auditor' },
        })
      ).toBe('NON_IT')
    })

    it('classifies IT engineering roles accurately', () => {
      expect(
        getEmployeeCategory({
          department: { name: 'Engineering' },
          designation: { name: 'Senior Software Developer' },
        })
      ).toBe('IT')
    })
  })

  describe('Assets QR & Barcode Exact Matching', () => {
    it('extracts sequence strictly from complete codes without matching partial inputs wrongly', () => {
      expect(extractExactCodeSequence('OKL-GEN-2026-146')).toBe(146)
      expect(extractExactCodeSequence('LP-2026-146')).toBe(146)
      expect(extractEmployeeNumber('OKL-GEN-2026-146')).toBe(146)
      expect(extractExactCodeSequence('OKL-GEN-2026-14')).toBe(14)
      expect(extractExactCodeSequence('OKL-GEN-2026-')).toBeNull()
    })

    it('parses structured multiline asset QR payloads cleanly', () => {
      const parsed = parseStructuredAssetQrText(
        '=== OKLUT IT ASSET TAG ===\nLaptop ID: LP-2026-146\nEmployee Name: C Navya\nEmployee ID: OKL-GEN-2026-146\nEmployee Mail: navya@oklut.com'
      )
      expect(parsed.laptopCode).toBe('LP-2026-146')
      expect(parsed.employeeName).toBe('C Navya')
      expect(parsed.employeeId).toBe('OKL-GEN-2026-146')
      expect(parsed.employeeEmail).toBe('navya@oklut.com')
    })
  })

  describe('Documents — Disallow Video Files & Swap Document Name/Format Lists', () => {
    it('blocks video MIME types and extensions while allowing documents/images', () => {
      expect(isVideoFile({ name: 'demo.mp4', type: 'video/mp4' })).toBe(true)
      expect(isVideoFile({ name: 'clip.MKV', type: '' })).toBe(true)
      expect(isVideoFile({ name: 'offer.pdf', type: 'application/pdf' })).toBe(false)
      expect(isVideoFile({ name: 'id_card.png', type: 'image/png' })).toBe(false)
    })

    it('provides file formats for Document Type and document names for Document Name', () => {
      expect(DOCUMENT_FORMAT_TYPES).toContain('PDF')
      expect(DOCUMENT_FORMAT_TYPES).toContain('Word (DOC/DOCX)')
      expect(GENERAL_DOC_NAMES).toContain('Offer Letter')
      expect(GENERAL_DOC_NAMES).toContain('Resume')
      expect(detectDocumentFormatFromFile('resume_2026.pdf')).toBe('PDF')
      expect(detectDocumentFormatFromFile('id.jpeg')).toBe('JPG')
    })
  })

  describe('Parking — Duplicate Vehicle & Employee Prevention', () => {
    it('rejects duplicate vehicle plate or employee parking requests', async () => {
      vi.spyOn(supabase, 'from').mockReturnValue({
        select: () => ({
          order: async () => ({ data: [], error: null }),
        }),
        insert: () => ({
          select: () => ({
            single: async () => ({ data: null, error: new Error('mock offline') }),
          }),
        }),
      } as any)

      await submitVehicleParkingRequest({
        employee_id: 'emp-101',
        employee_code: 'OKL-GEN-2026-101',
        employee_name: 'Test User',
        employee_email: 'test@oklut.com',
        vehicle_type: '4-Wheeler',
        vehicle_number: 'TS 09 AB 1234',
        license_number: 'TS0920200012345',
      })

      await expect(
        submitVehicleParkingRequest({
          employee_id: 'emp-102',
          employee_code: 'OKL-GEN-2026-102',
          employee_name: 'Other User',
          employee_email: 'other@oklut.com',
          vehicle_type: '4-Wheeler',
          vehicle_number: 'TS09AB1234',
        })
      ).rejects.toThrow(/Duplicate/i)

      await expect(
        submitVehicleParkingRequest({
          employee_id: 'emp-101',
          employee_code: 'OKL-GEN-2026-101',
          employee_name: 'Test User',
          employee_email: 'test@oklut.com',
          vehicle_type: '2-Wheeler',
          vehicle_number: 'TS 09 CD 5678',
        })
      ).rejects.toThrow(/Duplicate/i)
    })
  })

  describe('Notifications, Tasks, and Payroll Fixes', () => {
    it('routes meeting hall approval requests only to HR/Admin and hides from regular employees', async () => {
      const sampleNotifications = [
        {
          id: 'n1',
          user_id: null,
          employee_id: null,
          title: 'Meeting Hall Booking Request: Sprint Demo',
          message: 'New booking request',
          link: '/meeting-hall',
          is_read: false,
          created_at: new Date().toISOString(),
        },
        {
          id: 'n2',
          user_id: null,
          employee_id: null,
          title: 'Upcoming Holiday: New Year',
          message: '2027-01-01',
          link: '/holidays',
          is_read: false,
          created_at: new Date().toISOString(),
        },
      ]

      const notifResult = Promise.resolve({ data: sampleNotifications, error: null })
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'notifications') {
          return {
            select: () => ({
              order: () => ({
                limit: () => Object.assign(notifResult, { or: () => notifResult }),
              }),
            }),
          } as any
        }
        return {
          select: () => ({
            or: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        } as any
      })

      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { user: { id: 'u-hr', email: 'hr@oklut.com' } } },
      } as any)

      const hrNotifs = await fetchNotifications({ roleName: 'HR', userId: 'u-hr' })
      expect(hrNotifs.map((n) => n.id)).toContain('n1')
      expect(hrNotifs.map((n) => n.id)).toContain('n2')

      const empNotifs = await fetchNotifications({ roleName: 'Employee', userId: 'u-emp', employeeId: 'e-emp' })
      expect(empNotifs.map((n) => n.id)).not.toContain('n1')
      expect(empNotifs.map((n) => n.id)).toContain('n2')
    })

    it('extracts Testing department sector from task metadata JSON in fetchTasks', async () => {
      const mockTasks = [
        {
          id: 't-1',
          title: 'Regression run',
          department_id: 'dept-testing',
          department_sector: JSON.stringify({ sector: 'Testing', code: 'PRJ-01' }),
          status: 'todo',
        },
      ]

      vi.spyOn(supabase, 'from').mockImplementation(() => ({
        select: () => ({
          order: async () => ({ data: mockTasks, error: null }),
        }),
      }) as any)

      const tasks = await fetchTasks()
      expect((tasks[0] as any).department_sector_name).toBe('Testing')
      expect(tasks[0].project_code).toBe('PRJ-01')
    })

    it('enriches generated payroll rows with zero values from payroll_profiles or employee salary', async () => {
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'payroll') {
          return {
            select: () => ({
              order: () => ({
                eq: async () => ({
                  data: [
                    {
                      id: 'pay-1',
                      employee_id: 'emp-1',
                      pay_period: '2026-10',
                      basic_salary: 0,
                      hra: 0,
                      allowances: 0,
                      bonus: 0,
                      deductions: 0,
                      tax: 0,
                      provident_fund: 0,
                      net_salary: 0,
                      present_days: 22,
                      total_days: 31,
                      status: 'generated',
                      employee: { first_name: 'Alice', last_name: 'Smith', basic_salary: 40000 },
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          } as any
        }
        return {
          select: async () => ({
            data: [
              {
                employee_id: 'emp-1',
                basic_salary: 50000,
                hra: 15000,
                allowances: 5000,
                bonus: 2000,
                pf_percent: 12,
                tax_percent: 5,
              },
            ],
            error: null,
          }),
        } as any
      })

      const rows = await fetchPayroll('2026-10')
      expect(rows[0].basic_salary).toBe(50000)
      expect(rows[0].hra).toBe(15000)
      expect(rows[0].allowances).toBe(5000)
      expect(rows[0].bonus).toBe(2000)
      expect(rows[0].net_salary).toBeGreaterThan(0)
    })
  })

  describe('Excel Export & Payroll Import (xlsx replacement)', () => {
    it('builds and round-trips payroll template .xlsx files cleanly', async () => {
      const sampleEmployees = [
        {
          id: 'emp-1',
          employee_code: 'OKL-GEN-2026-101',
          first_name: 'Alice',
          last_name: 'Smith',
          email: 'alice@oklut.com',
          basic_salary: 50000,
          hra: 15000,
          allowances: 5000,
          bonus: 2000,
        },
      ] as any

      const sheetData = buildPayrollTemplateSheetData(sampleEmployees, [], '2026-12')
      const blob = await writeXlsxFile(sheetData, { sheet: 'Payroll 2026-12' }).toBlob()
      const buf = await blob.arrayBuffer()
      const file = new File([buf], 'Payroll_Template_2026-12.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })

      const parsed = await parsePayrollExcel(file, sampleEmployees, '2026-12')
      expect(parsed.period).toBe('2026-12')
      expect(parsed.matchedRows).toHaveLength(1)
      expect(parsed.unmatchedRows).toHaveLength(0)
      expect(parsed.matchedRows[0]).toMatchObject({
        employeeId: 'emp-1',
        employeeCode: 'OKL-GEN-2026-101',
        basicSalary: 50000,
        hra: 15000,
        allowances: 5000,
        bonus: 2000,
      })
    })

    it('parses UTF-8 BOM CSV payroll uploads with quoted fields', async () => {
      const sampleEmployees = [
        {
          id: 'emp-2',
          employee_code: 'OKL-GEN-2026-102',
          first_name: 'Bob',
          last_name: 'Jones',
          email: 'bob@oklut.com',
        },
      ] as any

      const csv = '\uFEFFEmployee Code,Employee Name,Basic Salary,HRA,Allowances,Pay Period\nOKL-GEN-2026-102,"Jones, Bob","60,000",20000,5000,2026-11\n'
      const file = new File([csv], 'payroll.csv', { type: 'text/csv' })

      const parsed = await parsePayrollExcel(file, sampleEmployees, '2026-12')
      expect(parsed.matchedRows).toHaveLength(1)
      expect(parsed.matchedRows[0].employeeId).toBe('emp-2')
      expect(parsed.matchedRows[0].basicSalary).toBe(60000)
      expect(parsed.matchedRows[0].hra).toBe(20000)
      expect(parsed.matchedRows[0].payPeriod).toBe('2026-11')
    })

    it('rejects legacy binary .xls files with a helpful error', async () => {
      const oleHeader = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00])
      const file = new File([oleHeader], 'legacy.xls', { type: 'application/vnd.ms-excel' })

      await expect(parsePayrollExcel(file, [], '2026-12')).rejects.toThrow(/Legacy binary \.xls/)
    })

    it('exports generic table rows to .xlsx sheet format cleanly', async () => {
      const sheetData = buildExportSheetData(
        [
          { header: 'Name', accessor: (r) => r.name },
          { header: 'Salary', accessor: (r) => r.salary },
        ],
        [{ name: 'Alice', salary: 72000 }]
      )

      const blob = await writeXlsxFile(sheetData, { sheet: 'Data' }).toBlob()
      const sheets = await readXlsxFile(await blob.arrayBuffer())
      expect(sheets[0].sheet).toBe('Data')
      expect(sheets[0].data[0]).toEqual(['Name', 'Salary'])
      expect(sheets[0].data[1]).toEqual(['Alice', 72000])
    })
  })

  describe('Employee Names — Alphabets Only Enforcement', () => {
    it('strips numbers and special characters when sanitizing first and last name input', () => {
      expect(sanitizePersonNameInput('366513246463')).toBe('')
      expect(sanitizePersonNameInput('Jane123')).toBe('Jane')
      expect(sanitizePersonNameInput('John@123! Doe_9')).toBe('John Doe')
      expect(sanitizePersonNameInput('ch Harika')).toBe('ch Harika')
    })

    it('validates that employee names accept only alphabets and reject digits or symbols', () => {
      expect(validatePersonName('Jane', 'First name')).toBeNull()
      expect(validatePersonName('ch Harika', 'First name')).toBeNull()
      expect(validatePersonName('36651324', 'First name')).toMatch(/alphabets/i)
      expect(validatePersonName('Jane123', 'First name')).toMatch(/alphabets/i)
      expect(validatePersonName('Jane-Doe', 'Last name')).toMatch(/alphabets/i)
      expect(validatePersonName('   ', 'Last name')).toMatch(/required/i)
    })

    it('rejects numeric first_name or last_name at the employee API layer', async () => {
      await expect(
        createEmployee({
          first_name: '366513246463',
          last_name: 'Doe',
          email: 'test@oklut.com',
          phone: '9876543210',
          joining_date: '2026-12-02',
        })
      ).rejects.toThrow(/alphabets/i)

      await expect(
        updateEmployee('emp-1', { last_name: '51563453' })
      ).rejects.toThrow(/alphabets/i)
    })

    it('validates candidate email addresses properly', () => {
      expect(validateEmailAddress('jane.doe@oklut.com')).toBeNull()
      expect(validateEmailAddress('547sferghjyhnggbh')).toMatch(/valid Email Address/i)
      expect(validateEmailAddress('')).toMatch(/required/i)
    })
  })
})
