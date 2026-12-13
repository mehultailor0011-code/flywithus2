import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import { supabase } from './lib/supabase'
import { sha256 } from './lib/parsers'
import { formatPaise, rupeesToPaise } from './lib/money'
import { matchPlatformOrder } from './lib/match'
import { exportCsv } from './lib/exportCsv'
import { channelFromRegister, normalizeSavedReports, parseReport, reportLabel } from './lib/imports'
import type { ParsedReport, ReportType } from './lib/imports'
import FlyWithUsLoader from './components/FlyWithUsLoader'

type Screen = 'Dashboard' | 'Uploads' | 'Matching' | 'Food cost' | 'Expenses' | 'Cash tally' | 'Settings'
type FoodCostChange = { outlet: string; item: string; variant: string; cost: number; effective: string }

const outlets = ['Prahladnagar', 'Bodakdev']
const screens: Screen[] = ['Dashboard', 'Uploads', 'Matching', 'Food cost', 'Expenses', 'Cash tally', 'Settings']
const savedImportsKey = 'flywithus.saved-imports.v1'

function reportHasMappedOutlet(report: ParsedReport): boolean {
  return outlets.some((outlet) => report.outlet.toLowerCase().includes(outlet.toLowerCase()))
}

function isParsedReport(value: unknown): value is ParsedReport {
  if (!value || typeof value !== 'object') return false
  const report = value as Record<string, unknown>
  return typeof report.hash === 'string' &&
    typeof report.fileName === 'string' &&
    typeof report.reportType === 'string' &&
    Array.isArray(report.rows) &&
    Array.isArray(report.columns)
}

function restoreSavedImports(): { imports: ParsedReport[]; error: string } {
  try {
    const saved = localStorage.getItem(savedImportsKey)
    if (!saved) return { imports: [], error: '' }
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed) || !parsed.every(isParsedReport)) {
      throw new Error('Saved import data has an unexpected format.')
    }
    return { imports: normalizeSavedReports(parsed), error: '' }
  } catch (error) {
    console.error('Could not restore saved imports:', error)
    return {
      imports: [],
      error: 'Saved imports could not be loaded from this browser. Check browser storage and reload.',
    }
  }
}

function App() {
  const [authed, setAuthed] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [screen, setScreen] = useState<Screen>('Dashboard')
  const [restoredImports] = useState(restoreSavedImports)
  const [savedImports, setSavedImports] = useState(restoredImports.imports)
  const storageError = restoredImports.error

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setAuthed(Boolean(data.session)))
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setAuthed(Boolean(session)))
    return () => data.subscription.unsubscribe()
  }, [])

  async function login(event: FormEvent) {
    event.preventDefault()
    if (!supabase) {
      setAuthed(true)
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setAuthError(error.message)
  }

  async function logout() {
    if (supabase) await supabase.auth.signOut()
    setAuthed(false)
  }

  function persistImports(next: ParsedReport[]): string {
    try {
      localStorage.setItem(savedImportsKey, JSON.stringify(next))
      setSavedImports(next)
      return ''
    } catch (error) {
      console.error('Could not save imports:', error)
      return 'Could not save in this browser. Check available storage and try again.'
    }
  }

  function saveImports(reports: ParsedReport[]) {
    const hashes = new Set(savedImports.map((item) => item.hash))
    const additions = reports.filter((report) => !hashes.has(report.hash))
    if (!additions.length) return { saved: 0, error: 'These files were already saved.' }
    const next = [...savedImports, ...additions]
    const error = persistImports(next)
    return error ? { saved: 0, error } : { saved: additions.length, error: '' }
  }

  function removeSavedImport(hash: string) {
    const next = savedImports.filter((report) => report.hash !== hash)
    const error = persistImports(next)
    if (error) console.error('Could not remove saved import:', error)
    return error ? 'Could not remove this saved import from browser storage.' : ''
  }

  function updateFoodCostRow(hash: string, rowIndex: number, update: FoodCostChange): string {
    const next = savedImports.map((report) => report.hash !== hash ? report : {
      ...report,
      rows: report.rows.map((row, index) => index !== rowIndex ? row : {
        ...row,
        outlet: update.outlet,
        reference: update.item,
        details: update.variant,
        amountPaise: update.cost,
        date: update.effective || row.date,
      }),
    })
    return persistImports(next)
  }

  function removeFoodCostRow(hash: string, rowIndex: number): string {
    const next = savedImports.map((report) => report.hash !== hash ? report : {
      ...report,
      rows: report.rows.filter((_, index) => index !== rowIndex),
    })
    return persistImports(next)
  }

  if (!authed) return <Login email={email} password={password} setEmail={setEmail} setPassword={setPassword} error={authError} login={login} demo={!supabase} />

  return (
    <div className="app">
      <aside>
        <div className="brand"><img src="/brand/flywithus-growth-mark.png" alt="Fly with Us Growth" /></div>
        <nav>{screens.map((item) => <button key={item} className={screen === item ? 'active' : ''} onClick={() => setScreen(item)}>{item}</button>)}</nav>
        <button className="logout" onClick={logout}>Sign out</button>
      </aside>
      <main>
        <Topbar />
        {storageError && <div className="storage-warning">{storageError}</div>}
        {screen === 'Dashboard' && <Dashboard imports={savedImports} />}
        {screen === 'Uploads' && <Uploads imports={savedImports} onSave={saveImports} onRemoveSaved={removeSavedImport} />}
        {screen === 'Matching' && <Matching />}
        {screen === 'Food cost' && <FoodCost
          imports={savedImports}
          onUpdateImportedRow={updateFoodCostRow}
          onRemoveImportedRow={removeFoodCostRow}
        />}
        {screen === 'Expenses' && <Expenses />}
        {screen === 'Cash tally' && <CashTally imports={savedImports} />}
        {screen === 'Settings' && <Settings />}
      </main>
    </div>
  )
}

function Login({ email, password, setEmail, setPassword, error, login, demo }: {
  email: string; password: string; setEmail: (value: string) => void; setPassword: (value: string) => void;
  error: string; login: (event: FormEvent) => void; demo: boolean
}) {
  return (
    <div className="login-page">
      <form className="login-card" onSubmit={login}>
        <img className="login-logo" src="/brand/flywithus-wordmark.png" alt="Fly with Us Growth" />
        <p>AI Restaurant Profit &amp; Loss Analyzer</p>
        {demo && <div className="notice">Demo mode: Supabase is not configured. Use any email and password.</div>}
        <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required={!demo} /></label>
        <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required={!demo} /></label>
        {error && <div className="error">{error}</div>}
        <button type="submit">Sign in</button>
      </form>
    </div>
  )
}

function Topbar() {
  const [outlet, setOutlet] = useState('All outlets')
  return (
    <header className="topbar">
      <div><label>Outlet<select value={outlet} onChange={(event) => setOutlet(event.target.value)}><option>All outlets</option>{outlets.map((item) => <option key={item}>{item}</option>)}</select></label></div>
      <div className="date-filter"><label>From<input type="date" defaultValue="2026-12-01" /></label><label>To<input type="date" defaultValue="2026-12-13" /></label></div>
    </header>
  )
}

type DashboardDay = {
  date: string
  outlet: string
  direct: number
  zomato: number
  swiggy: number
  missing: string[]
}

function Dashboard({ imports }: { imports: ParsedReport[] }) {
  const days = new Map<string, DashboardDay>()
  const coverage = new Map<string, Set<ReportType>>()

  function ensureDay(date: string, outlet: string) {
    const key = `${date}|${outlet}`
    if (!days.has(key)) days.set(key, { date, outlet, direct: 0, zomato: 0, swiggy: 0, missing: [] })
    return days.get(key)!
  }

  for (const imported of imports) {
    const outlet = imported.outlet || 'Unknown outlet'
    if ((imported.reportType === 'zomato-settlement' || imported.reportType === 'swiggy-settlement')
      && imported.periodStart && imported.periodEnd) {
      const current = new Date(`${imported.periodStart}T12:00:00`)
      const last = new Date(`${imported.periodEnd}T12:00:00`)
      while (current <= last) {
        const date = current.toISOString().slice(0, 10)
        const key = `${date}|${outlet}`
        ensureDay(date, outlet)
        if (!coverage.has(key)) coverage.set(key, new Set())
        coverage.get(key)!.add(imported.reportType)
        current.setDate(current.getDate() + 1)
      }
    }

    for (const row of imported.rows) {
      if (!row.date) continue
      const day = ensureDay(row.date, row.outlet || outlet)
      if (imported.reportType === 'orderloop-register' && channelFromRegister(row.channel) === 'direct') {
        day.direct += row.salesPaise ?? 0
      } else if (imported.reportType === 'zomato-settlement' && row.status.toLowerCase().includes('delivered')) {
        day.zomato += row.payoutPaise ?? 0
      } else if (imported.reportType === 'swiggy-settlement' &&
        row.channel.toLowerCase() === 'swiggy' && row.status.toLowerCase() === 'delivered') {
        day.swiggy += row.payoutPaise ?? 0
      }
    }
  }

  const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || a.outlet.localeCompare(b.outlet))
  for (const row of rows) {
    const present = coverage.get(`${row.date}|${row.outlet}`) ?? new Set<ReportType>()
    if (!present.has('zomato-settlement')) row.missing.push('Zomato')
    if (!present.has('swiggy-settlement')) row.missing.push('Swiggy')
  }
  const directTotal = rows.reduce((sum, row) => sum + row.direct, 0)
  const zomatoTotal = rows.reduce((sum, row) => sum + row.zomato, 0)
  const swiggyTotal = rows.reduce((sum, row) => sum + row.swiggy, 0)
  const pendingCount = rows.filter((row) => row.missing.length > 0).length
  const exportRows = rows.map((row) => ({
    Date: row.date,
    Outlet: row.outlet,
    'Direct sales ex-GST': formatPaise(row.direct),
    'Zomato net payout': formatPaise(row.zomato),
    'Swiggy net payout': formatPaise(row.swiggy),
    'Final profit': 'Not calculated',
    Status: row.missing.length ? `Pending platform data: ${row.missing.join(', ')}` : 'Incomplete: food cost and expenses not imported',
  }))

  return (
    <section>
      <div className="page-heading"><div><h1>Dashboard</h1><p>Day-wise totals from saved reports</p></div>{rows.length > 0 && <button onClick={() => exportCsv('pnl.csv', exportRows)}>Export CSV</button>}</div>
      <p className="data-note">Final profit is withheld until food cost and expense data are available. Platform reports can be added later; saved dates will update automatically.</p>
      <div className="cards">
        <Card title="Direct sales ex-GST" value={formatPaise(directTotal)} />
        <Card title="Zomato net payout" value={formatPaise(zomatoTotal)} />
        <Card title="Swiggy net payout" value={formatPaise(swiggyTotal)} />
        <Card title="Pending platform days" value={String(pendingCount)} accent />
      </div>
      <div className="table-card"><table><thead><tr><th>Date</th><th>Outlet</th><th>Direct sales ex-GST</th><th>Zomato net payout</th><th>Swiggy net payout</th><th>Food cost</th><th>Expenses</th><th>Final profit</th><th>Status</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={`${row.date}-${row.outlet}`}><td>{row.date}</td><td>{row.outlet}</td><td>{formatPaise(row.direct)}</td><td>{formatPaise(row.zomato)}</td><td>{formatPaise(row.swiggy)}</td><td>—</td><td>—</td><td className="strong">—</td><td><span className="badge pending">{row.missing.length ? `Pending: ${row.missing.join(', ')}` : 'Incomplete: food cost / expenses'}</span></td></tr>)}</tbody>
      </table></div>
      {rows.length === 0 && <div className="empty-state">No saved report data yet. Open Uploads, add one or more reports, review the extracted rows, then save. You do not need to upload every report at once.</div>}
    </section>
  )
}

function Card({ title, value, accent = false }: { title: string; value: string; accent?: boolean }) {
  return <div className={accent ? 'card accent' : 'card'}><span>{title}</span><strong>{value}</strong></div>
}

function Uploads({ imports, onSave, onRemoveSaved }: {
  imports: ParsedReport[]
  onSave: (reports: ParsedReport[]) => { saved: number; error: string }
  onRemoveSaved: (hash: string) => string
}) {
  const [pending, setPending] = useState<{ key: string; fileName: string; report?: ParsedReport; error?: string }[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const outletMissing = pending.some((item) => item.report && !reportHasMappedOutlet(item.report))

  async function addFiles(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    setMessage('')
    const next: typeof pending = []
    const seen = new Set([
      ...imports.map((item) => item.hash),
      ...pending.map((item) => item.report?.hash).filter((hash): hash is string => Boolean(hash)),
    ])
    for (const file of Array.from(files)) {
      try {
        const hash = await sha256(file)
        if (seen.has(hash)) {
          next.push({ key: `${hash}-${Date.now()}`, fileName: file.name, error: 'This exact file is already selected or saved.' })
          continue
        }
        seen.add(hash)
        const parsed = await parseReport(file, hash)
        next.push({ key: hash, fileName: file.name, report: parsed })
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Could not read this workbook.'
        next.push({ key: `${file.name}-${Date.now()}-${next.length}`, fileName: file.name, error: errorMessage })
      }
    }
    setPending((current) => [...current, ...next])
    setBusy(false)
  }

  function saveSelected() {
    const reports = pending.flatMap((item) => item.report ? [item.report] : [])
    const result = onSave(reports)
    setMessage(result.error || `Saved ${result.saved} report file${result.saved === 1 ? '' : 's'} in this browser. You can add missing platform reports later.`)
    if (result.saved) setPending((current) => current.filter((item) => !item.report || !reports.includes(item.report)))
  }

  function removeSaved(hash: string, fileName: string) {
    if (!window.confirm(`Remove saved file "${fileName}" and exclude its data from the dashboard?`)) return
    setMessage(onRemoveSaved(hash) || `Removed ${fileName}.`)
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Uploads</h1><p>Add any reports available now; missing platform reports can be added later.</p></div></div>
      <div className="upload-instructions">
        <strong>1. Select one or more Excel reports</strong>
        <p>Supported reports: Orderloop register, item sales, by-channel, cash movements, food cost template, Zomato settlement, and Swiggy/Toing settlement.</p>
        <p>Selected files are only staged until you press Save. Remove a wrong file before saving. Saving a partial set is allowed.</p>
        <p className="storage-note">Saved reports stay in this browser on this device. They are not yet synced to Supabase.</p>
        <input type="file" accept=".xlsx" multiple disabled={busy} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = '' }} />
      </div>
      {message && <div className="notice upload-message">{message}</div>}
      {busy && <div className="upload-card upload-loading"><FlyWithUsLoader fullscreen={false} size={220} label="Reading reports" /></div>}
      {pending.length > 0 && <>
        <div className="page-heading review-heading"><div><h2>2. Review before saving</h2><p>{pending.filter((item) => item.report).length} valid report(s); save even if other reports are not available yet. {outletMissing && 'Choose an outlet for each report before saving.'}</p></div><button disabled={busy || outletMissing || !pending.some((item) => item.report)} onClick={saveSelected}>Save selected files</button></div>
        {pending.map((item) => item.report
          ? <ReportPreview
              key={item.key}
              report={item.report}
              onOutletChange={(outlet) => setPending((current) => current.map((row) => row.key === item.key && row.report
                ? { ...row, report: { ...row.report, outlet, rows: row.report.rows.map((record) => ({ ...record, outlet })) } }
                : row))}
              onRemove={() => setPending((current) => current.filter((row) => row.key !== item.key))}
            />
          : <div className="upload-error" key={item.key}><div><strong>{item.fileName}</strong><p>{item.error}</p></div><button className="remove-button" onClick={() => setPending((current) => current.filter((row) => row.key !== item.key))}>Remove</button></div>)}
      </>}
      <div className="table-card"><h2>3. Saved reports ({imports.length})</h2>
        {imports.length === 0 ? <p>No reports saved yet.</p> : imports.map((item) =>
          <div className="saved-import" key={item.hash}>
            <div><strong>{item.fileName}</strong><span>{reportLabel(item.reportType)} · {item.rows.length} extracted rows · {item.periodStart && item.periodEnd ? `${item.periodStart} to ${item.periodEnd}` : 'period not available'}</span></div>
            <button className="remove-button" onClick={() => removeSaved(item.hash, item.fileName)}>Remove saved file</button>
          </div>,
        )}
      </div>
    </section>
  )
}

function ReportPreview({ report, onOutletChange, onRemove }: {
  report: ParsedReport
  onOutletChange: (outlet: string) => void
  onRemove: () => void
}) {
  const shownRows = report.rows.slice(0, 8)
  const asMoney = (value: number | null) => value === null ? '—' : formatPaise(value)
  const selectedOutlet = outlets.find((outlet) => report.outlet.toLowerCase().includes(outlet.toLowerCase())) ?? ''
  return (
    <div className="table-card report-preview">
      <div className="preview-heading">
        <div><h3>{report.fileName}</h3><p>{reportLabel(report.reportType)} · outlet: {report.outlet} · {report.rows.length} rows</p></div>
        <button className="remove-button" onClick={onRemove}>Remove file</button>
      </div>
      <label className="outlet-mapping">Save under outlet
        <select value={selectedOutlet} onChange={(event) => onOutletChange(event.target.value)}>
          <option value="">Select outlet…</option>
          {outlets.map((outlet) => <option key={outlet} value={outlet}>{outlet}</option>)}
        </select>
      </label>
      <p className="detected-columns"><strong>Detected columns:</strong> {report.columns.join(' · ')}</p>
      {report.warnings.map((warning) => <p className="warning-text" key={warning}>{warning}</p>)}
      <div className="table-scroll"><table><thead><tr><th>Date</th><th>Channel / type</th><th>Reference / item</th><th>Sales / net value</th><th>Payout</th><th>Amount / gross</th><th>Status / details</th></tr></thead>
        <tbody>{shownRows.map((row, index) => <tr key={`${row.reference}-${index}`}><td>{row.date ?? '—'}</td><td>{row.channel || '—'}</td><td>{row.reference || '—'}</td><td>{asMoney(row.salesPaise)}</td><td>{asMoney(row.payoutPaise)}</td><td>{asMoney(row.amountPaise)}</td><td>{row.status || row.details || '—'}</td></tr>)}</tbody>
      </table></div>
      {report.rows.length > shownRows.length && <p className="preview-count">Showing first {shownRows.length} of {report.rows.length} extracted rows.</p>}
    </div>
  )
}

function Matching() {
  const [items, setItems] = useState([
    { id: 'ZM-1042', platform: 'Zomato', date: '2026-12-12', amount: rupeesToPaise(459.23), status: 'Needs review' },
    { id: 'SW-8821', platform: 'Swiggy', date: '2026-12-12', amount: rupeesToPaise(320), status: 'Needs review' },
  ])
  function runMatch() {
    const orderloop = [
      { id: 'OL-3001', paidPaise: rupeesToPaise(459.23), datetime: '2026-12-12T13:20:00', orderId: 'ZM-1042' },
      { id: 'OL-3002', paidPaise: rupeesToPaise(320), datetime: '2026-12-12T14:10:00' },
    ]
    setItems((old) => old.map((item) => {
      const result = matchPlatformOrder({ id: item.id, paidPaise: item.amount, datetime: item.date }, orderloop)
      return { ...item, status: result.status === 'matched' ? `Matched: ${result.matchId}` : 'Needs review' }
    }))
  }
  return (
    <section><div className="page-heading"><div><h1>Matching review</h1><p>Platform orders requiring a certain match</p></div><button onClick={runMatch}>Run matching</button></div>
      <div className="table-card"><table><thead><tr><th>Platform order</th><th>Platform</th><th>Date</th><th>Paid amount</th><th>Status</th><th>Action</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.id}</td><td>{item.platform}</td><td>{item.date}</td><td>{formatPaise(item.amount)}</td><td><span className={item.status.startsWith('Matched') ? 'badge ok' : 'badge pending'}>{item.status}</span></td><td><button className="small" onClick={() => setItems((old) => old.map((row) => row.id === item.id ? { ...row, status: 'Matched manually' } : row))}>Review</button></td></tr>)}</tbody></table></div>
    </section>
  )
}

type ManualFoodCost = FoodCostChange & { id: string }

type FoodCostDisplayRow = FoodCostChange & {
  key: string
  source: string
  sourceHash?: string
  sourceIndex?: number
  manualId?: string
}

const manualFoodCostKey = 'flywithus.food-cost-manual.v1'

function isManualFoodCost(value: unknown): value is ManualFoodCost {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.id === 'string' &&
    typeof row.outlet === 'string' &&
    typeof row.item === 'string' &&
    typeof row.variant === 'string' &&
    typeof row.cost === 'number' &&
    typeof row.effective === 'string'
}

function restoreManualFoodCosts(): { rows: ManualFoodCost[]; error: string } {
  try {
    const saved = localStorage.getItem(manualFoodCostKey)
    if (!saved) return { rows: [], error: '' }
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed) || !parsed.every(isManualFoodCost)) {
      throw new Error('Saved manual food-cost data has an unexpected format.')
    }
    return { rows: parsed, error: '' }
  } catch (error) {
    console.error('Could not restore manual food costs:', error)
    return { rows: [], error: 'Manual food-cost entries could not be loaded from this browser.' }
  }
}

function FoodCost({
  imports,
  onUpdateImportedRow,
  onRemoveImportedRow,
}: {
  imports: ParsedReport[]
  onUpdateImportedRow: (hash: string, rowIndex: number, update: FoodCostChange) => string
  onRemoveImportedRow: (hash: string, rowIndex: number) => string
}) {
  const [initialManualRows] = useState(restoreManualFoodCosts)
  const [manualRows, setManualRows] = useState(initialManualRows.rows)
  const [error, setError] = useState(initialManualRows.error)
  const [item, setItem] = useState('')
  const [variant, setVariant] = useState('')
  const [outlet, setOutlet] = useState('')
  const [cost, setCost] = useState('')
  const [effective, setEffective] = useState('')
  const [editingKey, setEditingKey] = useState('')
  const [editItem, setEditItem] = useState('')
  const [editVariant, setEditVariant] = useState('')
  const [editOutlet, setEditOutlet] = useState('')
  const [editCost, setEditCost] = useState('')
  const [editEffective, setEditEffective] = useState('')

  const importedRows: FoodCostDisplayRow[] = imports
    .filter((report) => report.reportType === 'food-cost-template')
    .flatMap((report) => report.rows.flatMap((row, rowIndex) => row.amountPaise === null ? [] : [{
      key: `${report.hash}:${rowIndex}`,
      sourceHash: report.hash,
      sourceIndex: rowIndex,
      outlet: row.outlet || report.outlet,
      item: row.reference,
      variant: row.details,
      cost: row.amountPaise,
      effective: row.date ?? '',
      source: report.fileName,
    }]))
  const rows: FoodCostDisplayRow[] = [
    ...importedRows,
    ...manualRows.map((row) => ({ ...row, key: row.id, manualId: row.id, source: 'Manual' })),
  ]

  function persistManualRows(next: ManualFoodCost[]): boolean {
    try {
      localStorage.setItem(manualFoodCostKey, JSON.stringify(next))
      setManualRows(next)
      setError('')
      return true
    } catch (cause) {
      console.error('Could not save manual food costs:', cause)
      setError('Could not save this food-cost change in browser storage.')
      return false
    }
  }

  function add(event: FormEvent) {
    event.preventDefault()
    const costRupees = Number(cost)
    if (!item.trim() || !outlet || !cost || !Number.isFinite(costRupees) || costRupees < 0) {
      setError('Choose an outlet and enter an item with a valid non-negative cost.')
      return
    }
    const next = [...manualRows, {
      id: crypto.randomUUID(),
      outlet,
      item: item.trim(),
      variant: variant.trim(),
      cost: rupeesToPaise(costRupees),
      effective,
    }]
    if (!persistManualRows(next)) return
    setItem('')
    setVariant('')
    setOutlet('')
    setCost('')
    setEffective('')
  }

  function startEdit(row: FoodCostDisplayRow) {
    setEditingKey(row.key)
    setEditItem(row.item)
    setEditVariant(row.variant)
    setEditOutlet(row.outlet)
    setEditCost((row.cost / 100).toFixed(2))
    setEditEffective(row.effective)
    setError('')
  }

  function saveEdit(event: FormEvent) {
    event.preventDefault()
    const costRupees = Number(editCost)
    if (!editingKey || !editItem.trim() || !editOutlet || !editCost ||
      !Number.isFinite(costRupees) || costRupees < 0) {
      setError('Choose an outlet and enter an item with a valid non-negative cost.')
      return
    }
    const update = {
      outlet: editOutlet,
      item: editItem.trim(),
      variant: editVariant.trim(),
      cost: rupeesToPaise(costRupees),
      effective: editEffective,
    }
    const row = rows.find((candidate) => candidate.key === editingKey)
    if (!row) {
      setEditingKey('')
      return
    }
    if (row.sourceHash && row.sourceIndex !== undefined) {
      const saveError = onUpdateImportedRow(row.sourceHash, row.sourceIndex, update)
      if (saveError) {
        setError(saveError)
        return
      }
    } else if (row.manualId) {
      const next = manualRows.map((manual) => manual.id === row.manualId ? { ...manual, ...update } : manual)
      if (!persistManualRows(next)) return
    }
    setEditingKey('')
    setError('')
  }

  function removeRow(row: FoodCostDisplayRow) {
    if (!window.confirm(`Remove food cost for "${row.item}"?`)) return
    const saveError = row.sourceHash && row.sourceIndex !== undefined
      ? onRemoveImportedRow(row.sourceHash, row.sourceIndex)
      : row.manualId
        ? persistManualRows(manualRows.filter((manual) => manual.id !== row.manualId))
          ? ''
          : 'Could not remove this food-cost entry from browser storage.'
        : 'Could not identify this food-cost entry.'
    if (saveError) setError(saveError)
    if (editingKey === row.key) setEditingKey('')
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Food cost</h1><p>Imported and manually entered item costs; edit or remove rows below.</p></div></div>
      {error && <div className="error food-cost-error">{error}</div>}
      <form className="inline-form" onSubmit={add}>
        <select aria-label="Outlet for food cost" value={outlet} onChange={(event) => setOutlet(event.target.value)} required>
          <option value="">Select outlet</option>{outlets.map((name) => <option key={name}>{name}</option>)}
        </select>
        <input aria-label="Item name" placeholder="Item name" value={item} onChange={(event) => setItem(event.target.value)} required />
        <input aria-label="Variant" placeholder="Variant (optional)" value={variant} onChange={(event) => setVariant(event.target.value)} />
        <input aria-label="Cost in rupees" type="number" min="0" step="0.01" placeholder="Cost (Rs)" value={cost} onChange={(event) => setCost(event.target.value)} required />
        <input aria-label="Effective date" type="date" value={effective} onChange={(event) => setEffective(event.target.value)} />
        <button>Add cost</button>
      </form>
      {editingKey && <form className="inline-form food-cost-edit" onSubmit={saveEdit}>
        <select aria-label="Edit outlet" value={editOutlet} onChange={(event) => setEditOutlet(event.target.value)} required>
          <option value="">Select outlet</option>{outlets.map((name) => <option key={name}>{name}</option>)}
        </select>
        <input aria-label="Edit item name" value={editItem} onChange={(event) => setEditItem(event.target.value)} required />
        <input aria-label="Edit variant" placeholder="Variant" value={editVariant} onChange={(event) => setEditVariant(event.target.value)} />
        <input aria-label="Edit cost in rupees" type="number" min="0" step="0.01" value={editCost} onChange={(event) => setEditCost(event.target.value)} required />
        <input aria-label="Edit effective date" type="date" value={editEffective} onChange={(event) => setEditEffective(event.target.value)} />
        <button>Save changes</button>
        <button type="button" className="remove-button" onClick={() => setEditingKey('')}>Cancel</button>
      </form>}
      <div className="table-card"><table><thead><tr><th>Outlet</th><th>Item</th><th>Variant</th><th>Cost</th><th>Effective date</th><th>Source</th><th>Actions</th></tr></thead><tbody>{rows.map((row) => <tr key={row.key}>
        <td>{row.outlet}</td><td>{row.item}</td><td>{row.variant || '—'}</td><td>{formatPaise(row.cost)}</td><td>{row.effective || '—'}</td><td>{row.source}</td>
        <td><div className="row-actions"><button type="button" className="small" onClick={() => startEdit(row)}>Edit</button><button type="button" className="remove-button" onClick={() => removeRow(row)}>Remove</button></div></td>
      </tr>)}</tbody></table>
        {rows.length === 0 && <p>No food-cost rows imported yet. Upload a labeled Food Cost workbook to preview and save its items.</p>}
      </div>
    </section>
  )
}

function Expenses() {
  const [daily, setDaily] = useState([{ date: '2026-12-13', description: 'Cleaning supplies', amount: 150000 }])
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  function add(event: FormEvent) {
    event.preventDefault()
    if (!description || !amount) return
    setDaily((old) => [...old, { date: new Date().toISOString().slice(0, 10), description, amount: rupeesToPaise(Number(amount)) }])
    setDescription(''); setAmount('')
  }
  const monthly = [
    ['Rent', 4500000], ['Staff salary', 3200000], ['Electricity', 78000], ['Gas', 42000],
  ]
  return (
    <section><div className="page-heading"><div><h1>Expenses</h1><p>Daily and monthly fixed expenses</p></div></div>
      <h2>Daily expenses</h2><form className="inline-form" onSubmit={add}><input placeholder="Description" value={description} onChange={(event) => setDescription(event.target.value)} /><input type="number" min="0" step="0.01" placeholder="Amount (Rs)" value={amount} onChange={(event) => setAmount(event.target.value)} /><button>Add expense</button></form>
      <div className="table-card"><table><thead><tr><th>Date</th><th>Description</th><th>Amount</th></tr></thead><tbody>{daily.map((row, index) => <tr key={index}><td>{row.date}</td><td>{row.description}</td><td>{formatPaise(row.amount)}</td></tr>)}</tbody></table></div>
      <h2>Monthly fixed expenses</h2><div className="table-card"><table><thead><tr><th>Category</th><th>Monthly amount</th><th>Per day</th></tr></thead><tbody>{monthly.map(([category, value]) => <tr key={String(category)}><td>{category}</td><td>{formatPaise(Number(value))}</td><td>{formatPaise(Math.round(Number(value) / 31))}</td></tr>)}</tbody></table></div>
    </section>
  )
}

function CashTally({ imports }: { imports: ParsedReport[] }) {
  const denominations = [500, 200, 100, 50, 20, 10, 5, 2, 1]
  const [counts, setCounts] = useState<Record<number, number>>({})
  const total = denominations.reduce((sum, denomination) => sum + rupeesToPaise(denomination * (counts[denomination] ?? 0)), 0)
  const registerReports = imports.filter((report) => report.reportType === 'orderloop-register')
  const cashRows = registerReports.flatMap((report) => report.rows).filter((row) => /\bcash\b/i.test(row.details))
  const orderloopCash = cashRows.reduce((sum, row) => sum + (row.amountPaise ?? 0), 0)
  const hasCashCount = Object.values(counts).some((count) => count > 0)
  const difference = hasCashCount && cashRows.length ? total - orderloopCash : null
  return (
    <section><div className="page-heading"><div><h1>Cash inward & tally</h1><p>Enter the number of notes or coins</p></div></div>
      <div className="tally-grid"><div className="table-card"><h2>Denominations</h2>{denominations.map((denomination) => <label className="denomination" key={denomination}><span>Rs {denomination}</span><input type="number" min="0" value={counts[denomination] ?? ''} onChange={(event) => setCounts((old) => ({ ...old, [denomination]: Number(event.target.value) }))} /></label>)}</div>
      <div className="table-card tally"><h2>Tally</h2><div><span>Cash counted from denominations</span><strong>{formatPaise(total)}</strong></div><div><span>Orderloop cash payments (uploaded register)</span><strong>{cashRows.length ? formatPaise(orderloopCash) : registerReports.length ? 'No cash-payment rows found' : 'Not available — upload register'}</strong></div><div className={difference === null ? '' : difference === 0 ? 'matched-row' : 'mismatch-row'}><span>Difference</span><strong>{difference === null ? '—' : formatPaise(difference)}</strong></div><p className="data-note">Only entered denominations and cash payments from uploaded Orderloop registers are compared.</p></div></div>
    </section>
  )
}

function Settings() {
  const [royalty, setRoyalty] = useState('4')
  const [gst, setGst] = useState('5')
  return (
    <section><div className="page-heading"><div><h1>Settings</h1><p>Mappings, users and P&L rules</p></div></div>
      <div className="settings-grid">
        <div className="table-card"><h2>Outlet platform IDs</h2><table><thead><tr><th>Outlet</th><th>Orderloop</th><th>Zomato</th><th>Swiggy</th></tr></thead><tbody>{outlets.map((outlet) => <tr key={outlet}><td>{outlet}</td><td><input defaultValue={`OL-TEST-${outlet.slice(0, 3).toUpperCase()}`} /></td><td><input defaultValue={`ZM-TEST-${outlet.slice(0, 3).toUpperCase()}`} /></td><td><input defaultValue={`SW-TEST-${outlet.slice(0, 3).toUpperCase()}`} /></td></tr>)}</tbody></table></div>
        <div className="table-card"><h2>P&L settings</h2><label>Royalty %<input type="number" value={royalty} onChange={(event) => setRoyalty(event.target.value)} /></label><label>GST % (revenue ex-GST)<input type="number" value={gst} onChange={(event) => setGst(event.target.value)} /></label><label>Royalty base<select><option>Net sales ex-GST</option></select></label><button onClick={() => alert(`Saved: royalty ${royalty}%, GST ${gst}%`)}>Save settings</button></div>
        <div className="table-card"><h2>Users & roles</h2><table><thead><tr><th>User</th><th>Role</th><th>Outlets</th></tr></thead><tbody><tr><td>admin@example.com</td><td>Owner/admin</td><td>All outlets</td></tr><tr><td>manager@example.com</td><td>Outlet manager</td><td>Prahladnagar</td></tr></tbody></table></div>
      </div>
    </section>
  )
}

export default App
