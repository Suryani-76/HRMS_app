export function validateCity(val?: string): string | null {
  if (!val || !val.trim()) return null
  const t = val.trim()
  if (/\d/.test(t)) {
    return 'City cannot contain numbers. Enter letters only.'
  }
  if (!/^[a-zA-Z\s.'-]{2,50}$/.test(t)) {
    return 'City must contain letters only (min 2 characters).'
  }
  return null
}

export function validateState(val?: string): string | null {
  if (!val || !val.trim()) return null
  const t = val.trim()
  if (/\d/.test(t)) {
    return 'State cannot contain numbers. Enter letters only.'
  }
  if (!/^[a-zA-Z\s.'-]{2,50}$/.test(t)) {
    return 'State must contain letters only (min 2 characters).'
  }
  return null
}

export function validateCountry(val?: string): string | null {
  if (!val || !val.trim()) return null
  const t = val.trim()
  if (/\d/.test(t)) {
    return 'Country cannot contain numbers. Enter letters only.'
  }
  if (!/^[a-zA-Z\s.'-]{2,50}$/.test(t)) {
    return 'Country must contain letters only.'
  }
  return null
}

export function validatePostalCode(val?: string): string | null {
  if (!val || !val.trim()) return null
  const t = val.trim()
  if (/[a-zA-Z]/.test(t)) {
    return 'Postal code cannot contain letters. Enter numbers only.'
  }
  if (!/^\d+$/.test(t)) {
    return 'Postal code must contain numeric digits only.'
  }
  if (t.length < 5 || t.length > 6) {
    return 'Postal code must be 5 or 6 digits (e.g. 500081).'
  }
  return null
}

/**
 * Strips numbers and non-alphabet characters from person names while keeping internal word spaces.
 */
export function sanitizePersonNameInput(val: string): string {
  return val
    .replace(/[^A-Za-z\s]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\s+/, '')
}

/**
 * Validates that a person name contains only English alphabets (and spaces between words).
 */
export function validatePersonName(val?: string, label = 'Name'): string | null {
  const trimmed = (val ?? '').trim().replace(/\s+/g, ' ')
  if (!trimmed) {
    return `${label} is required.`
  }
  if (/\d/.test(trimmed)) {
    return `${label} must contain only alphabets (no numbers).`
  }
  if (!/^[A-Za-z]+(?:\s+[A-Za-z]+)*$/.test(trimmed)) {
    return `${label} must contain only alphabets (no numbers or special characters).`
  }
  return null
}

/**
 * Validates that an email address follows standard name@domain.tld formatting.
 */
export function validateEmailAddress(val?: string): string | null {
  const trimmed = (val ?? '').trim()
  if (!trimmed) {
    return 'Email Address is required.'
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return 'Please enter a valid Email Address (e.g. jane@example.com).'
  }
  return null
}

