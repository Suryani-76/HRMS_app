import writeXlsxFile, { type Cell, type SheetData } from 'write-excel-file/browser'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

export type ExportColumn = {
  header: string
  accessor: (row: Record<string, unknown>) => string | number
}

function toExcelCellValue(val: unknown): Cell {
  if (val === null || val === undefined) return ''
  if (typeof val === 'number') return Number.isFinite(val) ? val : ''
  if (typeof val === 'boolean' || typeof val === 'string') return val
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? '' : val
  return String(val)
}

/**
 * Builds header-formatted sheet data for `.xlsx` export.
 */
export function buildExportSheetData(columns: ExportColumn[], rows: Record<string, unknown>[]): SheetData {
  const headerRow = columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const }))
  const bodyRows = rows.map((row) => columns.map((c) => toExcelCellValue(c.accessor(row))))
  return [headerRow, ...bodyRows]
}

export function exportExcel(filename: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  const sheetData = buildExportSheetData(columns, rows)
  const colWidths = columns.map((c) => ({
    width: Math.min(Math.max(c.header.length + 4, 12), 40),
  }))

  void writeXlsxFile(sheetData, {
    sheet: 'Data',
    columns: colWidths,
    dateFormat: 'yyyy-mm-dd',
  })
    .toFile(`${filename}.xlsx`)
    .catch((err) => {
      console.error('Excel export failed:', err)
    })
}

export function exportPdf(title: string, subtitle: string, columns: ExportColumn[], rows: Record<string, unknown>[], filename: string) {
  const doc = new jsPDF()
  doc.setFontSize(16)
  doc.text(title, 14, 18)
  doc.setFontSize(10)
  doc.setTextColor(100)
  doc.text(subtitle, 14, 24)
  doc.setTextColor(0)

  autoTable(doc, {
    startY: 30,
    head: [columns.map((c) => c.header)],
    body: rows.map((row) => columns.map((c) => String(c.accessor(row)))),
    styles: { fontSize: 9 },
    headStyles: { fillColor: [81, 69, 157] },
  })

  doc.save(`${filename}.pdf`)
}

export function downloadCsv(filename: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  const headers = columns.map((c) => c.header)
  const body = rows.map((row) => columns.map((c) => `"${String(c.accessor(row)).replace(/"/g, '""')}"`))
  const csv = [headers.join(','), ...body.map((r) => r.join(','))].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filename}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
