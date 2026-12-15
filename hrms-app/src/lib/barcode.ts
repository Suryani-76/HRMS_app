import QRCode from 'qrcode'
import JsBarcode from 'jsbarcode'

/**
 * Derives a clean numeric sequence from an employee code (e.g. "OKL-GEN-2026-107" -> 107).
 */
export function extractEmployeeNumber(employeeCode?: string | null): number {
  if (!employeeCode) return 101
  const matches = employeeCode.match(/\d+$/) || employeeCode.match(/\d+/)
  if (matches && matches[0]) {
    const num = parseInt(matches[0], 10)
    if (!isNaN(num) && num > 0) return num
  }
  // Fallback hash
  let hash = 0
  for (let i = 0; i < employeeCode.length; i++) {
    hash = (hash * 31 + employeeCode.charCodeAt(i)) % 900
  }
  return 100 + Math.abs(hash)
}

/**
 * Extracts structured fields from a scanned full QR asset tag if present.
 */
export function parseStructuredAssetQrText(raw: string): {
  laptopCode?: string
  employeeName?: string
  employeeId?: string
  employeeEmail?: string
  seatingNumber?: string
} {
  const text = (raw || '').trim()
  if (!text) return {}
  const laptopMatch = text.match(/Laptop\s*(?:ID|Code)?\s*:\s*([^\r\n|]+)/i)
  const nameMatch = text.match(/(?:Employee\s*)?Name\s*:\s*([^\r\n|]+)/i)
  const empIdMatch = text.match(/Employee\s*ID\s*:\s*([^\r\n|]+)/i) || text.match(/\bID\s*:\s*([^\r\n|]+)/i)
  const emailMatch = text.match(/(?:Employee\s*)?Mail\s*:\s*([^\r\n|]+)/i)
  const seatMatch = text.match(/Seating(?:\s*Number)?\s*:\s*([^\r\n|]+)/i)
  return {
    laptopCode: laptopMatch?.[1]?.trim(),
    employeeName: nameMatch?.[1]?.trim(),
    employeeId: empIdMatch?.[1]?.trim(),
    employeeEmail: emailMatch?.[1]?.trim(),
    seatingNumber: seatMatch?.[1]?.trim(),
  }
}

/**
 * Parses a complete trailing sequence number ONLY from complete asset/employee code strings
 * (e.g. LP-2026-146, OKL-GEN-2026-146, OKIN260146, #146). Never matches partial prefixes.
 */
export function extractExactCodeSequence(raw: string): number | null {
  const clean = (raw || '').trim().toUpperCase()
  if (!clean) return null
  const completeMatch =
    clean.match(/^(?:LP|OKL-[A-Z]+)-\d{4}-(\d{1,5})$/) ||
    clean.match(/^OKL-\d{4}-(\d{1,5})$/) ||
    clean.match(/^OKIN\d{2}(\d{3,5})$/) ||
    clean.match(/^#?(\d{2,5})$/)
  if (!completeMatch || !completeMatch[1]) return null
  const n = parseInt(completeMatch[1], 10)
  return !isNaN(n) && n > 0 ? n : null
}

/**
 * Generates a unique, standardized Laptop Code (e.g. "LP-2026-107" or "LP-107").
 */
export function generateLaptopCode(employeeCode?: string | null, customSerial?: string | null): string {
  if (customSerial && customSerial.trim()) {
    return customSerial.trim()
  }
  const num = extractEmployeeNumber(employeeCode)
  return `LP-2026-${String(num).padStart(3, '0')}`
}

/**
 * Generates an official Seating Number allocated according to Employee ID.
 * Formula:
 * - Floor 1 for 1-50, Floor 2 for 51-100, Floor 3 for 101-150, etc.
 * - Bay A through F
 * - Desk number matching employee sequence
 */
export function generateSeatingNumber(employeeCode?: string | null): {
  seatId: string
  floor: string
  bay: string
  fullLocation: string
} {
  const num = extractEmployeeNumber(employeeCode)
  const floorNum = Math.floor((num - 1) / 50) + 1
  const bayLetter = String.fromCharCode(65 + (Math.floor((num - 1) / 10) % 6))
  const seatId = `S-${num}`
  const fullLocation = `Floor ${floorNum} · Bay ${bayLetter} · Seat #${num}`

  return {
    seatId,
    floor: `Floor ${floorNum}`,
    bay: `Bay ${bayLetter}`,
    fullLocation,
  }
}

/**
 * Generates an official Parking Slot allocated according to Employee ID.
 */
export function generateParkingSlot(employeeCode?: string | null): {
  slotId: string
  level: string
  fullLocation: string
} {
  const num = extractEmployeeNumber(employeeCode)
  const level = num % 2 === 0 ? 'Basement 1 (B1)' : 'Basement 2 (B2)'
  const slotId = `P-${String(num).padStart(3, '0')}`
  const fullLocation = `${level} · Slot ${slotId}`

  return {
    slotId,
    level,
    fullLocation,
  }
}

/**
 * Generates the complete, human-readable text payload containing all 5 employee & hardware details.
 * When scanned by Google Lens or a phone camera, this entire multiline text appears on the phone screen.
 */
export function generateFullAssetDetailsText(params: {
  employeeName: string
  employeeId: string
  employeeEmail: string
  laptopCode: string
  seatingNumber: string
  department?: string
}): string {
  return `=== OKLUT IT ASSET TAG ===
Laptop ID: ${params.laptopCode}
Employee Name: ${params.employeeName}
Employee ID: ${params.employeeId}
Employee Mail: ${params.employeeEmail}
${params.department ? `Department: ${params.department}\n` : ''}Seating Number: ${params.seatingNumber}
Status: Verified Active IT Asset`
}

/**
 * Generates compact, high-reliability ASCII text for 1D Code 128 barcodes
 * encoding both Laptop Code and Employee ID so 1D barcodes stay crisp and
 * scannable from saved PNGs, screenshots, and handheld scanners.
 */
export function generateFullAssetBarcodeText(params: {
  employeeName: string
  employeeId: string
  employeeEmail: string
  laptopCode: string
  seatingNumber: string
}): string {
  const lp = (params.laptopCode || '').trim()
  const id = (params.employeeId || '').trim()
  if (lp && id && lp.toLowerCase() !== id.toLowerCase()) {
    return `${lp}|${id}`
  }
  return lp || id
}

/**
 * Generates a Barcode Data URL (PNG) using JsBarcode with integer bar widths
 * and full ISO/IEC 15417 quiet zones for reliable optical & software decoding.
 */
export function generateBarcodeDataUrl(
  text: string,
  options?: { displayValue?: boolean; width?: number; height?: number }
): string {
  try {
    const canvas = document.createElement('canvas')
    JsBarcode(canvas, text, {
      format: 'CODE128',
      lineColor: '#0f172a',
      width: options?.width ?? 2,
      height: options?.height ?? 68,
      displayValue: options?.displayValue ?? (text.length <= 32),
      fontSize: 13,
      font: 'monospace',
      textMargin: 4,
      margin: 22,
      background: '#ffffff',
    })
    return canvas.toDataURL('image/png')
  } catch (err) {
    console.error('Barcode generation error:', err)
    return ''
  }
}

/**
 * Generates a QR Code Data URL asynchronously.
 */
export async function generateQrCodeDataUrl(text: string, options?: QRCode.QRCodeToDataURLOptions): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      ...options,
    })
  } catch (err) {
    console.error('QR code generation error:', err)
    return ''
  }
}
