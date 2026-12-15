import type { Document, Project } from '@/lib/database.types'

export const PROJECT_DOC_TYPES = [
  'Word (.doc / .docx)',
  'Excel (.xls / .xlsx)',
  'PDF (.pdf)',
  'PowerPoint (.ppt / .pptx)',
  'Image (.jpg / .png)',
  'CSV / Text (.csv / .txt)',
  'Archive (.zip)',
  'Project Specification',
  'BRD / Business Requirements',
  'FRD / Functional Design',
  'System Architecture Diagram',
  'API Documentation',
  'Sprint Deliverable',
  'QA / Test Report',
  'Other',
]

export const GENERAL_DOC_NAMES = [
  'Offer Letter',
  'Resume',
  'ID Proof',
  'Address Proof',
  'Education',
  'Experience Letter',
  'Contract',
  'Payslip',
  'NDA',
  'Other Personal Document',
]

export const DOCUMENT_FORMAT_TYPES = [
  'PDF',
  'JPG',
  'PNG',
  'Word (DOC/DOCX)',
  'Excel (XLS/XLSX)',
  'CSV',
  'Text',
  'Other',
]

export const GENERAL_DOC_TYPES = DOCUMENT_FORMAT_TYPES

const VIDEO_EXT_REGEX = /\.(mp4|mov|avi|wmv|flv|mkv|webm|m4v|3gp|mpeg|mpg)$/i

export function isVideoFile(file: { name?: string; type?: string } | null | undefined): boolean {
  if (!file) return false
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true
  if (file.name && VIDEO_EXT_REGEX.test(file.name.trim())) return true
  return false
}

export function detectDocumentFormatFromFile(fileName?: string): string {
  const name = (fileName || '').toLowerCase()
  if (name.endsWith('.pdf')) return 'PDF'
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'JPG'
  if (name.endsWith('.png')) return 'PNG'
  if (name.endsWith('.doc') || name.endsWith('.docx')) return 'Word (DOC/DOCX)'
  if (name.endsWith('.xls') || name.endsWith('.xlsx')) return 'Excel (XLS/XLSX)'
  if (name.endsWith('.csv')) return 'CSV'
  if (name.endsWith('.txt')) return 'Text'
  return ''
}

export function getAcceptForDocType(docType?: string): string {
  switch (docType) {
    case 'PDF':
    case 'PDF (.pdf)':
      return '.pdf,application/pdf'
    case 'Word (DOC/DOCX)':
    case 'Word (.doc / .docx)':
      return '.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case 'Excel (XLS/XLSX)':
    case 'Excel (.xls / .xlsx)':
      return '.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'PowerPoint (.ppt / .pptx)':
      return '.ppt,.pptx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation'
    case 'JPG':
      return '.jpg,.jpeg,image/jpeg'
    case 'PNG':
      return '.png,image/png'
    case 'Image (.jpg / .png)':
      return '.jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp'
    case 'CSV':
      return '.csv,text/csv'
    case 'Text':
      return '.txt,text/plain'
    case 'CSV / Text (.csv / .txt)':
      return '.csv,.txt,text/csv,text/plain'
    case 'Archive (.zip)':
      return '.zip,.rar,.7z,application/zip'
    default:
      return '.pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip'
  }
}

export function validateFileMatchesDocType(
  file: { name?: string; type?: string } | null | undefined,
  docType?: string
): string | null {
  if (!file || !docType || docType === '__none__' || docType === 'Other') return null
  const fileName = (file.name || '').trim()
  const dotIdx = fileName.lastIndexOf('.')
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx + 1).toLowerCase() : ''
  const shownExt = ext ? `.${ext}` : 'unknown format'

  const rules: Record<string, { allowed: string[]; label: string }> = {
    PDF: { allowed: ['pdf'], label: 'PDF (.pdf)' },
    'PDF (.pdf)': { allowed: ['pdf'], label: 'PDF (.pdf)' },
    'Word (DOC/DOCX)': { allowed: ['doc', 'docx'], label: 'Word (.doc / .docx)' },
    'Word (.doc / .docx)': { allowed: ['doc', 'docx'], label: 'Word (.doc / .docx)' },
    'Excel (XLS/XLSX)': { allowed: ['xls', 'xlsx'], label: 'Excel (.xls / .xlsx)' },
    'Excel (.xls / .xlsx)': { allowed: ['xls', 'xlsx'], label: 'Excel (.xls / .xlsx)' },
    'PowerPoint (.ppt / .pptx)': { allowed: ['ppt', 'pptx'], label: 'PowerPoint (.ppt / .pptx)' },
    JPG: { allowed: ['jpg', 'jpeg'], label: 'JPG (.jpg / .jpeg)' },
    PNG: { allowed: ['png'], label: 'PNG (.png)' },
    'Image (.jpg / .png)': { allowed: ['jpg', 'jpeg', 'png', 'gif', 'webp'], label: 'Image (.jpg / .png)' },
    CSV: { allowed: ['csv'], label: 'CSV (.csv)' },
    Text: { allowed: ['txt'], label: 'Text (.txt)' },
    'CSV / Text (.csv / .txt)': { allowed: ['csv', 'txt'], label: 'CSV / Text (.csv / .txt)' },
    'Archive (.zip)': { allowed: ['zip', 'rar', '7z'], label: 'Archive (.zip / .rar)' },
  }

  const rule = rules[docType]
  if (!rule) return null

  if (!rule.allowed.includes(ext)) {
    const allowedList = rule.allowed.map((e) => `.${e}`).join(' or ')
    return `Invalid file type (${shownExt}). Selected format is "${rule.label}" — please upload a ${allowedList} file.`
  }

  return null
}

const LOCAL_PROJECT_DOCS_KEY = 'hrms_project_documents_v1'

export interface ProjectDocumentGroup {
  projectId: string
  projectCode: string
  projectName: string
  clientName?: string | null
  status?: string | null
  documents: Document[]
  totalSize: number
  lastUpdated: string
}

export function extractDocumentProject(doc: Document): {
  cleanName: string
  projectId?: string
  projectCode?: string
  projectName?: string
} {
  let cleanName = doc.name || 'Untitled Document'
  let projectId = doc.project_id || undefined
  let projectCode = doc.project_code || undefined
  let projectName = doc.project_name || undefined

  // Check if name has embedded [PRJ:{...}] metadata tag
  const match = cleanName.match(/\[PRJ:(\{.*?\})\]/)
  if (match && match[1]) {
    try {
      const parsed = JSON.parse(match[1])
      if (parsed.id && !projectId) projectId = parsed.id
      if (parsed.code && !projectCode) projectCode = parsed.code
      if (parsed.name && !projectName) projectName = parsed.name
      cleanName = cleanName.replace(/\[PRJ:(\{.*?\})\]/g, '').trim()
    } catch (e) {
      console.warn('Failed to parse embedded project metadata:', e)
    }
  }

  return { cleanName, projectId, projectCode, projectName }
}

export function enrichDocument(doc: Document): Document {
  const meta = extractDocumentProject(doc)
  return {
    ...doc,
    name: meta.cleanName,
    project_id: meta.projectId || doc.project_id,
    project_code: meta.projectCode || doc.project_code,
    project_name: meta.projectName || doc.project_name,
  }
}

export function getLocalProjectDocs(): Document[] {
  try {
    const raw = localStorage.getItem(LOCAL_PROJECT_DOCS_KEY)
    if (raw) {
      const items: Document[] = JSON.parse(raw)
      return items.map(enrichDocument)
    }
  } catch (err) {
    console.warn('Failed to load local project documents:', err)
  }
  return []
}

export function saveLocalProjectDoc(doc: Document) {
  try {
    const existing = getLocalProjectDocs().filter((d) => d.id !== doc.id)
    existing.unshift(enrichDocument(doc))
    localStorage.setItem(LOCAL_PROJECT_DOCS_KEY, JSON.stringify(existing))
  } catch (err) {
    console.warn('Failed to save local project document:', err)
  }
}

export function removeLocalProjectDoc(id: string) {
  try {
    const existing = getLocalProjectDocs().filter((d) => d.id !== id)
    localStorage.setItem(LOCAL_PROJECT_DOCS_KEY, JSON.stringify(existing))
  } catch (err) {
    console.warn('Failed to remove local project document:', err)
  }
}

export function mergeAndEnrichDocuments(remoteDocs: Document[], employeeId?: string): Document[] {
  const localDocs = getLocalProjectDocs()
  const map = new Map<string, Document>()

  // Add remote docs
  for (const doc of remoteDocs) {
    const enriched = enrichDocument(doc)
    map.set(enriched.id, enriched)
  }

  // Add local docs
  for (const doc of localDocs) {
    if (!employeeId || doc.employee_id === employeeId) {
      if (!map.has(doc.id)) {
        map.set(doc.id, enrichDocument(doc))
      } else {
        // Merge project metadata if remote lacked it
        const cur = map.get(doc.id)!
        map.set(doc.id, {
          ...cur,
          project_id: cur.project_id || doc.project_id,
          project_code: cur.project_code || doc.project_code,
          project_name: cur.project_name || doc.project_name,
        })
      }
    }
  }

  const list = Array.from(map.values())
  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  return list
}

export function filterVisibleDocuments(
  documents: Document[],
  assignedProjects: Project[],
  employeeId?: string,
  isManager?: boolean
): Document[] {
  if (isManager) return documents

  const projectIds = new Set(assignedProjects.map((p) => p.id))
  const projectCodes = new Set(
    assignedProjects.map((p) => p.project_code?.trim().toLowerCase()).filter(Boolean) as string[]
  )
  const projectNames = new Set(
    assignedProjects.map((p) => p.project_name?.trim().toLowerCase()).filter(Boolean) as string[]
  )

  return documents.filter((doc) => {
    if (employeeId && doc.employee_id === employeeId) return true
    const meta = extractDocumentProject(doc)
    if (meta.projectId && projectIds.has(meta.projectId)) return true
    if (meta.projectCode && projectCodes.has(meta.projectCode.trim().toLowerCase())) return true
    if (meta.projectName && projectNames.has(meta.projectName.trim().toLowerCase())) return true
    return false
  })
}

export function groupDocumentsByProject(
  documents: Document[],
  projects: Project[]
): {
  projectGroups: ProjectDocumentGroup[]
  generalDocuments: Document[]
} {
  const projectMap = new Map<string, ProjectDocumentGroup>()

  // Initialize groups for all known projects so empty projects are also discoverable in the directory
  for (const p of projects) {
    projectMap.set(p.id, {
      projectId: p.id,
      projectCode: p.project_code,
      projectName: p.project_name,
      clientName: p.client_name,
      status: p.status,
      documents: [],
      totalSize: 0,
      lastUpdated: p.updated_at || p.created_at,
    })
  }

  const generalDocuments: Document[] = []

  for (const doc of documents) {
    const enriched = enrichDocument(doc)
    const pId = enriched.project_id
    const pCode = enriched.project_code
    const pName = enriched.project_name

    if (pId && projectMap.has(pId)) {
      const group = projectMap.get(pId)!
      group.documents.push(enriched)
      group.totalSize += enriched.file_size || 0
      if (new Date(enriched.created_at).getTime() > new Date(group.lastUpdated).getTime()) {
        group.lastUpdated = enriched.created_at
      }
    } else if (pCode || pName) {
      // Find matching project by code or name
      const matchedProject = projects.find(
        (p) =>
          (pCode && p.project_code.toLowerCase() === pCode.toLowerCase()) ||
          (pName && p.project_name.toLowerCase() === pName.toLowerCase())
      )

      if (matchedProject && projectMap.has(matchedProject.id)) {
        const group = projectMap.get(matchedProject.id)!
        group.documents.push({
          ...enriched,
          project_id: matchedProject.id,
          project_code: matchedProject.project_code,
          project_name: matchedProject.project_name,
        })
        group.totalSize += enriched.file_size || 0
        if (new Date(enriched.created_at).getTime() > new Date(group.lastUpdated).getTime()) {
          group.lastUpdated = enriched.created_at
        }
      } else {
        // Do NOT create ghost project groups for deleted/non-existent projects lacking Head & Team Lead.
        // Fall back orphaned document into general documents without stale project tags.
        generalDocuments.push({
          ...enriched,
          project_id: null,
          project_code: null,
          project_name: null,
        })
      }
    } else {
      generalDocuments.push(enriched)
    }
  }

  // Convert to array and sort groups: projects with documents first, then alphabetically by code
  const projectGroups = Array.from(projectMap.values()).sort((a, b) => {
    if (a.documents.length > 0 && b.documents.length === 0) return -1
    if (a.documents.length === 0 && b.documents.length > 0) return 1
    return a.projectCode.localeCompare(b.projectCode)
  })

  return { projectGroups, generalDocuments }
}

export function filterProjectGroups(
  groups: ProjectDocumentGroup[],
  query: string,
  selectedCode?: string
): ProjectDocumentGroup[] {
  let filtered = groups

  if (selectedCode && selectedCode !== 'all') {
    filtered = filtered.filter(
      (g) =>
        g.projectCode.toLowerCase() === selectedCode.toLowerCase() ||
        g.projectId.toLowerCase() === selectedCode.toLowerCase()
    )
  }

  if (query.trim()) {
    const q = query.toLowerCase().trim()
    filtered = filtered.filter(
      (g) =>
        g.projectCode.toLowerCase().includes(q) ||
        g.projectName.toLowerCase().includes(q) ||
        (g.clientName && g.clientName.toLowerCase().includes(q)) ||
        g.documents.some(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            (d.doc_type && d.doc_type.toLowerCase().includes(q)) ||
            (d.employee && `${d.employee.first_name} ${d.employee.last_name}`.toLowerCase().includes(q))
        )
    )
  }

  return filtered
}
