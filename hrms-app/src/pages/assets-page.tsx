import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/shared/page-header'
import { useAuth } from '@/features/auth/auth-context'
import type { Asset, AssetIncident, Employee } from '@/lib/database.types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { TableSkeleton } from '@/components/shared/skeletons'
import { StatusPill } from '@/components/shared/status-pill'
import { formatDate } from '@/lib/format'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LaptopBarcodeTab } from '@/components/assets/laptop-barcode-tab'
import { Car, ExternalLink, QrCode } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEmployees } from '@/hooks/use-queries'

function computeIncidentPenalty(assetType?: string, incidentType?: string, prevIdLosses = 0): number {
  const aType = (assetType || '').toLowerCase()
  const iType = (incidentType || '').toLowerCase()

  if (aType === 'id card') {
    if (iType === 'lost') {
      if (prevIdLosses === 0) return 500
      if (prevIdLosses === 1) return 700
      return 1000
    }
    if (iType === 'stolen') return 500
    if (iType === 'damaged') return 300
  }
  if (aType === 'laptop') {
    if (iType === 'lost' || iType === 'stolen') return 25000
    if (iType === 'damaged') return 5000
  }
  if (aType === 'charger') {
    if (iType === 'lost' || iType === 'stolen') return 2500
    if (iType === 'damaged') return 1500
  }
  if (aType === 'mobile device') {
    if (iType === 'lost' || iType === 'stolen') return 15000
    if (iType === 'damaged') return 4000
  }
  if (iType === 'lost' || iType === 'stolen') return 2000
  if (iType === 'damaged') return 1000
  return 0
}

export default function AssetsPage() {
  const { isManager, employee } = useAuth()
  const { data: queryEmployees = [] } = useEmployees()
  
  const [assets, setAssets] = useState<(Asset & { employee?: Employee })[]>([])
  const [incidents, setIncidents] = useState<(AssetIncident & { asset?: Asset, employee?: Employee })[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)

  // Dialogs
  const [assetDialog, setAssetDialog] = useState(false)
  const [incidentDialog, setIncidentDialog] = useState(false)
  const [reassignAsset, setReassignAsset] = useState<(Asset & { employee?: Employee }) | null>(null)
  const [reassignEmpId, setReassignEmpId] = useState('')

  // Asset Form State
  const [type, setType] = useState('Laptop')
  const [serial, setSerial] = useState('')
  const [assignedTo, setAssignedTo] = useState('')

  // Incident Form State
  const [incidentAssetId, setIncidentAssetId] = useState('')
  const [incidentType, setIncidentType] = useState('Lost')
  const [incidentReport, setIncidentReport] = useState('')
  const [customPenalty, setCustomPenalty] = useState<string>('')
  
  const loadData = async () => {
    setLoading(true)
    
    // Load Assets directly from Supabase Cloud
    try {
      let assetQuery = supabase.from('assets').select('*, employee:employees(*)')
      if (!isManager && employee) assetQuery = assetQuery.eq('assigned_to', employee.id)
      const { data: aData, error: aErr } = await assetQuery.order('created_at', { ascending: false })
      if (!aErr && aData) {
        setAssets(aData as any[])
      } else {
        const { data: fallbackAssets } = await supabase.from('assets').select('*').order('created_at', { ascending: false })
        if (fallbackAssets) setAssets(fallbackAssets as any[])
      }
    } catch (err) {
      console.error('loadAssets error:', err)
    }

    // Load Incidents directly from Supabase Cloud
    try {
      let incidentQuery = supabase.from('asset_incidents').select('*, asset:assets(*), employee:employees(*)')
      if (!isManager && employee) incidentQuery = incidentQuery.eq('employee_id', employee.id)
      const { data: iData, error: iErr } = await incidentQuery.order('created_at', { ascending: false })
      if (!iErr && iData) {
        setIncidents(iData as any[])
      } else {
        const { data: fallbackIncidents } = await supabase.from('asset_incidents').select('*').order('created_at', { ascending: false })
        if (fallbackIncidents) setIncidents(fallbackIncidents as any[])
      }
    } catch (err) {
      console.error('loadIncidents error:', err)
    }

    // Load Employees for assignment dropdown
    try {
      const { data: eData } = await supabase.from('employees').select('*').order('first_name')
      if (eData) setEmployees(eData as Employee[])
    } catch (err) {
      console.error('loadEmployees error:', err)
    }
    
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [isManager, employee])

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!type) return

    try {
      const { error } = await supabase.from('assets').insert({
        type,
        serial_number: serial || null,
        assigned_to: assignedTo || null,
        status: 'Active',
        assigned_at: assignedTo ? new Date().toISOString() : null
      })

      if (error) {
        toast.error(`Database error: ${error.message}`)
        return
      }

      toast.success('Asset created successfully in Supabase!')
      setAssetDialog(false)
      setType('Laptop')
      setSerial('')
      setAssignedTo('')
      loadData()
    } catch (err: any) {
      toast.error(err.message || 'Failed to create asset')
    }
  }

  const handleReassignAsset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reassignAsset || !reassignEmpId) {
      toast.error('Please select an employee to assign this asset to.')
      return
    }
    try {
      const now = new Date().toISOString()
      const { error } = await supabase
        .from('assets')
        .update({
          assigned_to: reassignEmpId,
          assigned_at: now,
          status: 'Active',
        })
        .eq('id', reassignAsset.id)
      if (error) {
        toast.error(`Failed to assign asset: ${error.message}`)
        return
      }
      toast.success('Asset assigned successfully')
      setReassignAsset(null)
      setReassignEmpId('')
      loadData()
    } catch (err: any) {
      toast.error(err?.message || 'Failed to assign asset')
    }
  }

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!incidentAssetId) {
      toast.error('Please select an asset.')
      return
    }
    const trimmedReport = incidentReport.trim()
    const dummyTokens = new Set(['test', 'testing', 'dummy', 'asdf', 'qwerty', 'abc', '123', 'na', 'n/a', 'none', 'nil', 'xyz'])
    const lettersCount = (trimmedReport.match(/[a-zA-Z]/g) || []).length
    const isRepeatedChars = /^(.)\1{4,}$/.test(trimmedReport.replace(/\s+/g, ''))
    if (trimmedReport.length < 10 || lettersCount < 4 || dummyTokens.has(trimmedReport.toLowerCase()) || isRepeatedChars) {
      toast.error('Please enter a meaningful incident description (at least 10 characters with details, not dummy text).')
      return
    }

    const duplicateOpen = incidents.some(
      (i) =>
        i.asset_id === incidentAssetId &&
        i.incident_type === incidentType &&
        (i.status || 'Pending').toLowerCase() !== 'resolved'
    )
    if (duplicateOpen) {
      toast.error(`An active ${incidentType} incident report already exists for this asset.`)
      return
    }

    const isStandardFallback = incidentAssetId.startsWith('__standard__:')
    const standardAssetType = isStandardFallback ? incidentAssetId.replace('__standard__:', '') : ''

    let asset = isStandardFallback ? undefined : assets.find(a => a.id === incidentAssetId)
    let resolvedAssetId = incidentAssetId
    const targetEmployeeId = asset?.assigned_to || employee?.id
    if (!targetEmployeeId) {
      toast.error('Selected asset has no assigned employee.')
      return
    }

    if (isStandardFallback && standardAssetType) {
      const existingSameType = assets.find(
        (a) => a.assigned_to === targetEmployeeId && (a.type || '').toLowerCase() === standardAssetType.toLowerCase()
      )
      if (existingSameType) {
        asset = existingSameType
        resolvedAssetId = existingSameType.id
      } else {
        const empCode = employee?.employee_code || targetEmployeeId.slice(0, 8).toUpperCase()
        const generatedSerial = `${standardAssetType.replace(/\s+/g, '-').toUpperCase()}-${empCode}`
        const { data: createdAsset, error: createAssetErr } = await supabase
          .from('assets')
          .insert({
            type: standardAssetType,
            serial_number: generatedSerial,
            assigned_to: targetEmployeeId,
            status: incidentType,
          })
          .select()
          .single()
        if (createAssetErr || !createdAsset) {
          toast.error(`Unable to register asset for incident: ${createAssetErr?.message || 'Unknown error'}`)
          return
        }
        asset = createdAsset as Asset & { employee?: Employee }
        resolvedAssetId = createdAsset.id
      }
    }

    if (!asset) return

    const prevLosses = incidents.filter(i => i.employee_id === targetEmployeeId && i.incident_type === 'Lost' && i.asset?.type === 'ID Card').length
    const defaultPenalty = computeIncidentPenalty(asset.type, incidentType, prevLosses)
    const penalty = isManager && customPenalty.trim() !== '' ? Math.max(0, Number(customPenalty) || 0) : defaultPenalty

    try {
      const { error } = await supabase.from('asset_incidents').insert({
        asset_id: resolvedAssetId,
        employee_id: targetEmployeeId,
        incident_type: incidentType,
        report: incidentReport,
        penalty_charge: penalty,
        status: 'Pending'
      })

      if (error) {
        toast.error(`Database error: ${error.message}`)
        return
      }

      await supabase.from('assets').update({ status: incidentType }).eq('id', resolvedAssetId)

      toast.success(`Incident reported. Applicable penalty: ₹${penalty.toLocaleString('en-IN')}`)
      setIncidentDialog(false)
      setIncidentAssetId('')
      setIncidentReport('')
      setCustomPenalty('')
      loadData()
    } catch (err: any) {
      toast.error(err.message || 'Failed to report incident')
    }
  }

  const resolveIncident = async (incidentId: string) => {
    const { error } = await supabase.from('asset_incidents').update({ status: 'Resolved' }).eq('id', incidentId)
    if (error) toast.error('Failed to resolve')
    else {
      toast.success('Incident resolved')
      loadData()
    }
  }

  const printAcknowledgement = (incident: any) => {
    const content = `
EMPLOYEE ACKNOWLEDGEMENT
------------------------
Name: ${incident.employee?.first_name} ${incident.employee?.last_name}
Asset: ${incident.asset?.type} (${incident.asset?.serial_number})
Incident: ${incident.incident_type}
Date: ${formatDate(incident.created_at || new Date().toISOString())}
Penalty: ₹${incident.penalty_charge}

Employee Signature: ______________________
Date:               ______________________

HR Representative:  ______________________
Date:               ______________________
    `
    const win = window.open('', '_blank')
    if (win) {
      win.document.write(`<pre style="font-family: monospace; padding: 20px;">${content}</pre>`)
      win.document.close()
      setTimeout(() => win.print(), 250)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader 
        title={isManager ? "Asset Tracking" : "My Assets & Hardware QR"} 
        description={isManager ? "Manage company assets and track incidents." : "View your assigned assets and personal laptop QR code."}
      />

      <Tabs defaultValue="laptops">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <TabsList className="h-10 p-1">
            <TabsTrigger value="laptops" className="flex items-center gap-1.5 text-xs font-semibold">
              <QrCode className="h-4 w-4 text-indigo-600" /> {isManager ? 'Laptop QR Codes & Seating' : 'My Laptop QR Code & Seating'}
            </TabsTrigger>
            <TabsTrigger value="assets" className="text-xs font-semibold">Assigned Assets</TabsTrigger>
            <TabsTrigger value="incidents" className="text-xs font-semibold">Incident Reports</TabsTrigger>
          </TabsList>

          <Link to="/parking">
            <Button variant="outline" size="sm" className="h-9 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-semibold shadow-sm">
              <Car className="mr-1.5 h-3.5 w-3.5 text-indigo-600" /> Open Parking & QR Portal <ExternalLink className="ml-1 h-3 w-3 text-slate-400" />
            </Button>
          </Link>
        </div>

        <TabsContent value="laptops" className="space-y-4 pt-4">
          <LaptopBarcodeTab
            employees={(() => {
              const map = new Map<string, Employee>()
              employees.forEach((emp) => map.set(emp.id, emp))
              queryEmployees.forEach((emp) => map.set(emp.id, emp))
              return Array.from(map.values())
            })()}
            assets={assets}
            isManager={isManager}
          />
        </TabsContent>

        <TabsContent value="assets" className="space-y-4 pt-4">
          {isManager && (
            <div className="flex justify-end">
              <Button onClick={() => setAssetDialog(true)}>Add Asset</Button>
            </div>
          )}

          {loading ? <TableSkeleton rows={5} /> : (
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Serial/ID</th>
                    {isManager && <th className="px-4 py-3">Assigned To</th>}
                    <th className="px-4 py-3">Assigned / Created On</th>
                    <th className="px-4 py-3">Status</th>
                    {isManager && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a.id} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">{a.type}</td>
                      <td className="px-4 py-3">{a.serial_number || 'N/A'}</td>
                      {isManager && (
                        <td className="px-4 py-3">
                          {a.employee ? `${a.employee.first_name} ${a.employee.last_name}` : 'Unassigned'}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        {(a.assigned_at || a.created_at) ? formatDate(a.assigned_at || a.created_at!) : '—'}
                      </td>
                      <td className="px-4 py-3"><StatusPill status={a.status.toLowerCase()} /></td>
                      {isManager && (
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReassignAsset(a)
                              setReassignEmpId(a.assigned_to || '')
                            }}
                          >
                            {a.assigned_to ? 'Reassign' : 'Assign'}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {assets.length === 0 && (
                    <tr>
                      <td colSpan={isManager ? 6 : 4} className="text-center py-6 text-muted-foreground">No assets found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="incidents" className="space-y-4 pt-4">
          <div className="flex justify-end">
            <Button onClick={() => setIncidentDialog(true)}>Report Incident</Button>
          </div>

          {loading ? <TableSkeleton rows={5} /> : (
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3">Asset</th>
                    {isManager && <th className="px-4 py-3">Employee</th>}
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Penalty</th>
                    <th className="px-4 py-3">Status</th>
                    {isManager && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {incidents.map((i) => {
                    const displayPenalty =
                      i.penalty_charge > 0
                        ? i.penalty_charge
                        : computeIncidentPenalty(i.asset?.type, i.incident_type, 0)
                    return (
                    <tr key={i.id} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">{i.asset?.type} ({i.asset?.serial_number})</td>
                      {isManager && (
                        <td className="px-4 py-3">{i.employee?.first_name} {i.employee?.last_name}</td>
                      )}
                      <td className="px-4 py-3">
                        <span className="text-red-600 font-semibold">{i.incident_type}</span>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        ₹{displayPenalty.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3"><StatusPill status={i.status.toLowerCase()} /></td>
                      {isManager && (
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            {(i.asset?.type === 'Laptop' || i.asset?.type === 'ID Card') && (
                              <Button size="sm" variant="secondary" onClick={() => printAcknowledgement({ ...i, penalty_charge: displayPenalty })}>Print Form</Button>
                            )}
                            {i.status === 'Pending' && (
                              <Button size="sm" variant="outline" onClick={() => resolveIncident(i.id)}>Resolve</Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  )})}
                  {incidents.length === 0 && (
                    <tr>
                      <td colSpan={isManager ? 6 : 5} className="text-center py-6 text-muted-foreground">No incidents reported.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Asset Dialog */}
      <Dialog open={assetDialog} onOpenChange={setAssetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Asset</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateAsset} className="space-y-4">
            <div className="space-y-2">
              <Label>Asset Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Laptop">Laptop</SelectItem>
                  <SelectItem value="ID Card">ID Card</SelectItem>
                  <SelectItem value="Mobile Device">Mobile Device</SelectItem>
                  <SelectItem value="Charger">Charger</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Serial Number / Identifier</Label>
              <Input value={serial} onChange={e => setSerial(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Assign To</Label>
              <Select value={assignedTo} onValueChange={setAssignedTo}>
                <SelectTrigger><SelectValue placeholder="Select Employee" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="">Unassigned</SelectItem>
                  {employees.map(e => (
                    <SelectItem key={e.id} value={e.id}>{e.first_name} {e.last_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAssetDialog(false)}>Cancel</Button>
              <Button type="submit">Add Asset</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Incident Dialog */}
      <Dialog open={incidentDialog} onOpenChange={setIncidentDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report Incident</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleReportIncident} className="space-y-4">
            <div className="space-y-2">
              <Label>Select Asset</Label>
              <Select value={incidentAssetId} onValueChange={setIncidentAssetId}>
                <SelectTrigger><SelectValue placeholder="Select Asset" /></SelectTrigger>
                <SelectContent>
                  {(() => {
                    const rawSelectable = assets.filter(a => a.assigned_to === employee?.id || isManager)
                    const seenKeys = new Set<string>()
                    const uniqueAssets = rawSelectable.filter((a) => {
                      const key = `${(a.type || '').toLowerCase()}|${(a.serial_number || '').toLowerCase()}|${a.assigned_to || ''}`
                      if (seenKeys.has(key)) return false
                      seenKeys.add(key)
                      return true
                    })

                    const existingTypes = new Set(
                      uniqueAssets
                        .filter((a) => a.assigned_to === employee?.id)
                        .map((a) => (a.type || '').toLowerCase())
                    )
                    const missingStandardTypes = !isManager
                      ? ['Laptop', 'ID Card', 'Charger', 'Mobile Device'].filter(
                          (stdType) => !existingTypes.has(stdType.toLowerCase())
                        )
                      : uniqueAssets.length === 0
                        ? ['Laptop', 'ID Card', 'Charger', 'Mobile Device']
                        : []

                    return (
                      <>
                        {uniqueAssets.map(a => (
                          <SelectItem key={a.id} value={a.id}>{a.type} - {a.serial_number}</SelectItem>
                        ))}
                        {missingStandardTypes.map((stdType) => (
                          <SelectItem key={stdType} value={`__standard__:${stdType}`}>
                            {stdType} ({employee?.employee_code || 'Assigned Equipment'})
                          </SelectItem>
                        ))}
                      </>
                    )
                  })()}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Incident Type</Label>
              <Select value={incidentType} onValueChange={setIncidentType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Lost">Lost</SelectItem>
                  <SelectItem value="Damaged">Damaged</SelectItem>
                  <SelectItem value="Stolen">Stolen</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Report Details</Label>
              <Textarea value={incidentReport} onChange={e => setIncidentReport(e.target.value)} rows={3} placeholder="Please provide details..." />
            </div>
            {(() => {
              const selectedAsset = assets.find((a) => a.id === incidentAssetId)
              const selectedType =
                selectedAsset?.type ||
                (incidentAssetId.startsWith('__standard__:') ? incidentAssetId.replace('__standard__:', '') : '')
              const estPenalty = selectedType ? computeIncidentPenalty(selectedType, incidentType, 0) : 0
              return (
                <div className="space-y-2 border-t pt-2">
                  {selectedType && (
                    <div className="flex items-center justify-between text-xs bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-amber-900">
                      <span>Standard Policy Penalty ({selectedType} · {incidentType}):</span>
                      <span className="font-mono font-bold">₹{estPenalty.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  {isManager && (
                    <div className="space-y-1">
                      <Label className="text-xs">Penalty Amount (₹) — Optional HR Override</Label>
                      <Input
                        type="number"
                        min={0}
                        placeholder={String(estPenalty || 0)}
                        value={customPenalty}
                        onChange={(e) => setCustomPenalty(e.target.value)}
                      />
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Note: A penalty charge is levied according to company policy for lost, stolen, or damaged assets.
                  </p>
                </div>
              )
            })()}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIncidentDialog(false)}>Cancel</Button>
              <Button type="submit" variant="destructive">Submit Report</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reassign Asset Dialog */}
      <Dialog open={!!reassignAsset} onOpenChange={(o) => !o && setReassignAsset(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{reassignAsset?.assigned_to ? 'Reassign Asset' : 'Assign Asset'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleReassignAsset} className="space-y-4">
            <div className="space-y-1 text-xs text-muted-foreground">
              Asset: <strong className="text-foreground">{reassignAsset?.type}</strong> ({reassignAsset?.serial_number || 'N/A'})
            </div>
            <div className="space-y-2">
              <Label>Assign To Employee *</Label>
              <Select value={reassignEmpId} onValueChange={setReassignEmpId}>
                <SelectTrigger><SelectValue placeholder="Select Employee" /></SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.first_name} {e.last_name} ({e.employee_code || e.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReassignAsset(null)}>Cancel</Button>
              <Button type="submit">Save Assignment</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
