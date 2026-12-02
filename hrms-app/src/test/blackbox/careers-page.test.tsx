/**
 * BLACK-BOX TESTS — CareersPage
 * Verifies header OKLUT logo fitting and candidate Name & Email validation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('/oklut-logo.png', () => ({ default: '/oklut-logo.png' }))

import CareersPage from '@/pages/careers-page'
import { supabase } from '@/lib/supabase'

const sampleJobs = [
  {
    id: 'job-1',
    title: 'SAP Ariba SLP Techno-Functional Consultant',
    department_id: 'd1',
    department: { name: 'General' },
    location: 'Hyderabad',
    employment_type: 'Full-time',
    description: 'Consultant role',
    requirements: '3+ years',
    status: 'Open',
    published: true,
    created_at: '2026-12-01T00:00:00Z',
  },
]

describe('CareersPage — logo and application form validation', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'job_openings') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: sampleJobs, error: null }),
              }),
            }),
          }),
        } as any
      }
      return {
        insert: () => ({
          select: () => ({
            maybeSingle: async () => ({ data: { id: 'can-1' }, error: null }),
          }),
        }),
      } as any
    })
  })

  it('renders a properly sized trimmed header logo inside the top bar', async () => {
    render(
      <MemoryRouter>
        <CareersPage />
      </MemoryRouter>
    )

    const logos = await screen.findAllByAltText('OKLUT Logo')
    const headerLogoWrapper = logos[0].parentElement as HTMLElement
    expect(headerLogoWrapper.className).toContain('h-11')
    expect(headerLogoWrapper.className).toContain('overflow-hidden')
  })

  it('blocks numbers and special characters in Full Name and validates Email Address in apply modal', async () => {
    render(
      <MemoryRouter>
        <CareersPage />
      </MemoryRouter>
    )

    const applyButton = await screen.findByRole('button', { name: /Apply Now/i })
    fireEvent.click(applyButton)

    const nameInput = screen.getByLabelText(/Full Name/i) as HTMLInputElement
    const emailInput = screen.getByLabelText(/Email Address/i) as HTMLInputElement

    fireEvent.change(nameInput, { target: { value: '3555565256263' } })
    expect(nameInput.value).toBe('')
    expect(screen.getByText(/Full Name accepts alphabets only/i)).toBeInTheDocument()

    fireEvent.change(nameInput, { target: { value: 'Jane@123! Doe' } })
    expect(nameInput.value).toBe('Jane Doe')

    fireEvent.change(nameInput, { target: { value: 'Jane Alice' } })
    expect(nameInput.value).toBe('Jane Alice')
    expect(screen.queryByText(/Full Name accepts alphabets only/i)).not.toBeInTheDocument()

    fireEvent.change(emailInput, { target: { value: '547sferghjyhnggbh' } })
    fireEvent.blur(emailInput)
    expect(screen.getByText(/Please enter a valid Email Address/i)).toBeInTheDocument()

    fireEvent.change(emailInput, { target: { value: 'jane@example.com' } })
    await waitFor(() => {
      expect(screen.queryByText(/Please enter a valid Email Address/i)).not.toBeInTheDocument()
    })
  })
})
