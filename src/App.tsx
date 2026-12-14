import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import { supabase } from './lib/supabase'
import { sha256 } from './lib/parsers'
import {
  cashDenominations,
  cashShortExcessPaise,
  denominationCountsToPaise,
  formatPaise,
  rupeesToPaise,
} from './lib/money'
import { buildMatchReviewItems, matchDecisionKey, type MatchReviewDecision } from './lib/match'
import { exportCsv } from './lib/exportCsv'
import { mappedOutletForReport, parseMoneyToPaise, parseReport, reportLabel } from './lib/imports'
import type { OutletPlatformMapping, ParsedReport } from './lib/imports'
import type { DateRange } from './lib/dateRange'
import { buildDashboardData } from './lib/dashboard'
import type { DashboardData } from './lib/dashboard'
import FlyWithUsLoader, { FLY_WITH_US_LOADER_CYCLE_MS } from './components/FlyWithUsLoader'
import {
  loadCloudCashInward,
  loadCloudDailyExpenses,
  loadCloudMonthlyExpenses,
  loadCloudManualFoodCosts,
  loadCloudOutletMappings,
  loadCloudReports,
  migrateLegacyBrowserData,
  saveCloudCashInward,
  saveCloudDailyExpense,
  saveCloudMonthlyExpense,
  saveCloudManualFoodCost,
  saveCloudReports,
  deleteCloudReport,
  deleteCloudManualFoodCost,
  deleteCloudDailyExpense,
  deleteCloudMonthlyExpense,
  loadCloudMatchDecisions,
  saveCloudMatchDecision,
  deleteCloudMatchDecision,
} from './lib/cloudStorage'
import type { CashInwardState, DailyExpense, ManualFoodCost, MonthlyExpense } from './lib/cloudStorage'

type Screen = 'Dashboard' | 'Uploads' | 'Matching' | 'Food cost' | 'Expenses' | 'Cash Inward' | 'Tally' | 'Settings'
type FoodCostChange = { outlet: string; item: string; variant: string; cost: number; effective: string }

const outlets = [
  'Prahladnagar', 'Surdhara', 'Vastrapur', 'Bodakdev', 'Shyamal',
  'Maninagar', 'Ghodasar', 'Bapunagar', 'Nikol', 'Paldi',
]
const screens: Screen[] = ['Dashboard', 'Uploads', 'Matching', 'Food cost', 'Expenses', 'Cash Inward', 'Tally', 'Settings']
const AUTH_LOADER_MINIMUM_MS = FLY_WITH_US_LOADER_CYCLE_MS + 200

function reportHasMappedOutlet(report: ParsedReport): boolean {
  const reportOutlet = report.outlet.toLowerCase().replace(/[^a-z0-9]/g, '')
  return outlets.some((outlet) => outlet.toLowerCase().replace(/[^a-z0-9]/g, '') === reportOutlet)
}

function importedOutlets(imports: ParsedReport[]): string[] {
  return [...new Set(imports.flatMap((report) => [
    report.outlet,
    ...report.rows.map((row) => row.outlet),
  ]).filter((outlet) => outlet && outlet !== 'Unknown outlet'))].sort()
}

function latestImportedDate(imports: ParsedReport[]): string {
  return imports.flatMap((report) => report.rows.map((row) => row.date))
    .filter((date): date is string => Boolean(date))
    .sort()
    .at(-1) ?? ''
}

function latestPaymentModeDate(imports: ParsedReport[]): string {
  return imports.filter((report) => report.reportType === 'payment-mode-summary')
    .flatMap((report) => report.rows.map((row) => row.date))
    .filter((date): date is string => Boolean(date))
    .sort()
    .at(-1) ?? ''
}

function cashInwardKey(date: string, outlet: string): string {
  return `${date}|${outlet}`
}

function App() {
  const [authed, setAuthed] = useState(false)
  const [authLoading, setAuthLoading] = useState(Boolean(supabase))
  const [userId, setUserId] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [screen, setScreen] = useState<Screen>('Dashboard')
  const [dateFrom, setDateFrom] = useState('2026-12-01')
  const [dateTo, setDateTo] = useState('2026-12-13')
  const [appliedDateRange, setAppliedDateRange] = useState<DateRange>({ from: '2026-12-01', to: '2026-12-13' })
  const [selectedOutlet, setSelectedOutlet] = useState('All outlets')
  const [dateFilterError, setDateFilterError] = useState('')
  const [savedImports, setSavedImports] = useState<ParsedReport[]>([])
  const [outletMappings, setOutletMappings] = useState<OutletPlatformMapping[]>([])
  const [matchDecisions, setMatchDecisions] = useState<Record<string, MatchReviewDecision>>({})
  const [cashState, setCashState] = useState<CashInwardState>({ values: {}, denominations: {} })
  const [manualFoodCosts, setManualFoodCosts] = useState<ManualFoodCost[]>([])
  const [dailyExpenses, setDailyExpenses] = useState<DailyExpense[]>([])
  const [monthlyExpenses, setMonthlyExpenses] = useState<MonthlyExpense[]>([])
  const [dataLoading, setDataLoading] = useState(false)
  const [dataError, setDataError] = useState('')
  const [dataNotice, setDataNotice] = useState('')

  useEffect(() => {
    if (!supabase) return
    let active = true
    let loaderTimeout: number | undefined
    const loadingStartedAt = Date.now()
    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) setAuthError(error.message)
        setUserId(data.session?.user.id ?? '')
        setAuthed(Boolean(data.session))
        setDataLoading(Boolean(data.session))
      })
      .catch((error: unknown) => {
        if (!active) return
        console.error('Could not restore the Supabase session:', error)
        setAuthError(error instanceof Error ? error.message : 'Could not verify your session. Please sign in again.')
      })
      .finally(() => {
        if (!active) return
        const remaining = Math.max(0, AUTH_LOADER_MINIMUM_MS - (Date.now() - loadingStartedAt))
        loaderTimeout = window.setTimeout(() => {
          if (active) setAuthLoading(false)
        }, remaining)
      })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? '')
      setAuthed(Boolean(session))
      setDataLoading(Boolean(session))
      setDataError('')
      setDataNotice('')
      if (!session) {
        setSavedImports([])
        setOutletMappings([])
        setMatchDecisions({})
        setCashState({ values: {}, denominations: {} })
        setManualFoodCosts([])
        setDailyExpenses([])
        setMonthlyExpenses([])
      }
    })
    return () => {
      active = false
      if (loaderTimeout !== undefined) window.clearTimeout(loaderTimeout)
      data.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    let active = true
    void (async () => {
      let migrationNotice = ''
      try {
        migrationNotice = await migrateLegacyBrowserData(userId)
      } catch (error) {
        console.error('Could not migrate all legacy browser data to Supabase:', error)
        migrationNotice = error instanceof Error
          ? `Some old browser-only data was not migrated: ${error.message}`
          : 'Some old browser-only data was not migrated. See the browser console.'
      }
      try {
        const [reports, cash, foodCosts, daily, monthly] = await Promise.all([
          loadCloudReports(),
          loadCloudCashInward(),
          loadCloudManualFoodCosts(),
          loadCloudDailyExpenses(),
          loadCloudMonthlyExpenses(),
        ])
        if (!active) return
        setSavedImports(reports)
        setCashState(cash)
        setManualFoodCosts(foodCosts)
        setDailyExpenses(daily)
        setMonthlyExpenses(monthly)
        setDataNotice(migrationNotice)
        try {
          const mappings = await loadCloudOutletMappings()
          if (!active) return
          setOutletMappings(mappings)
        } catch (error) {
          if (!active) return
          console.error('Could not load outlet restaurant-ID mappings from Supabase:', error)
          const mappingNotice = error instanceof Error
            ? `Restaurant-ID mapping is unavailable: ${error.message}`
            : 'Restaurant-ID mapping is unavailable. Check Supabase permissions.'
          setDataNotice([migrationNotice, mappingNotice].filter(Boolean).join(' '))
        }
        try {
          const decisions = await loadCloudMatchDecisions()
          if (!active) return
          setMatchDecisions(decisions)
        } catch (error) {
          if (!active) return
          console.error('Could not load matching decisions from Supabase:', error)
          const decisionNotice = error instanceof Error
            ? `Matching Review decisions are unavailable: ${error.message}`
            : 'Matching Review decisions are unavailable. Check the Supabase migration and access policies.'
          setDataNotice([migrationNotice, decisionNotice].filter(Boolean).join(' '))
        }
      } catch (error) {
        if (!active) return
        console.error('Could not synchronize app data with Supabase:', error)
        setDataError(error instanceof Error ? error.message : 'Could not load app data from Supabase.')
      } finally {
        if (active) setDataLoading(false)
      }
    })()
    return () => { active = false }
  }, [userId])

  async function login(event: FormEvent) {
    event.preventDefault()
    setAuthError('')
    if (!supabase) {
      setAuthError('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY before signing in.')
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setAuthError(error.message)
  }

  async function logout() {
    if (supabase) {
      const { error } = await supabase.auth.signOut()
      if (error) {
        setAuthError(error.message)
        return
      }
    }
    setAuthed(false)
    setUserId('')
  }

  async function persistReport(nextReport: ParsedReport): Promise<string> {
    if (!userId) return 'Sign in to Supabase before saving report data.'
    try {
      await saveCloudReports([nextReport], userId)
      setSavedImports((current) => {
        const index = current.findIndex((report) =>
          report.hash === nextReport.hash && report.reportType === nextReport.reportType &&
          report.outlet === nextReport.outlet,
        )
        if (index < 0) return [...current, nextReport]
        return current.map((report, rowIndex) => rowIndex === index ? nextReport : report)
      })
      return ''
    } catch (error) {
      console.error('Could not persist report in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save report data to Supabase.'
    }
  }

  async function saveImports(reports: ParsedReport[]) {
    const hashes = new Set(savedImports.map((item) => item.hash))
    const additions = reports.filter((report) => !hashes.has(report.hash))
    const reportSummaryUpdates = reports.filter((report) =>
      report.zomatoSummary &&
      savedImports.some((saved) =>
        saved.hash === report.hash &&
        saved.reportType === report.reportType &&
        saved.outlet === report.outlet &&
        !saved.zomatoSummary,
      ),
    )
    const toSave = [...additions, ...reportSummaryUpdates]
    if (!toSave.length) return { saved: 0, error: 'These files were already saved.' }
    if (!userId) return { saved: 0, error: 'Sign in to Supabase before saving reports.' }
    try {
      await saveCloudReports(toSave, userId)
      setSavedImports((current) => {
        const next = [...current]
        for (const report of toSave) {
          const index = next.findIndex((saved) =>
            saved.hash === report.hash &&
            saved.reportType === report.reportType &&
            saved.outlet === report.outlet,
          )
          if (index < 0) next.push(report)
          else next[index] = report
        }
        return next
      })
      return { saved: toSave.length, error: '' }
    } catch (error) {
      console.error('Could not save reports in Supabase:', error)
      return { saved: 0, error: error instanceof Error ? error.message : 'Could not save reports to Supabase.' }
    }
  }

  async function removeSavedImport(hash: string) {
    const report = savedImports.find((item) => item.hash === hash)
    if (!report) return 'Could not find this report in Supabase data.'
    try {
      await deleteCloudReport(report)
      setSavedImports((current) => current.filter((item) => item.hash !== hash))
      return ''
    } catch (error) {
      console.error('Could not remove report from Supabase:', error)
      return error instanceof Error ? error.message : 'Could not remove report from Supabase.'
    }
  }

  async function saveMatchDecision(
    outlet: string,
    platformOrderKey: string,
    orderloopOrderKey: string | null,
  ): Promise<string> {
    if (!userId) return 'Sign in to Supabase before saving matching decisions.'
    try {
      await saveCloudMatchDecision(outlet, platformOrderKey, orderloopOrderKey, userId)
      const decision = { outlet, platformOrderKey, orderloopOrderKey }
      setMatchDecisions((current) => ({
        ...current,
        [matchDecisionKey(outlet, platformOrderKey)]: decision,
      }))
      return ''
    } catch (error) {
      console.error('Could not save matching decision in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save the matching decision to Supabase.'
    }
  }

  async function clearMatchDecision(outlet: string, platformOrderKey: string): Promise<string> {
    try {
      await deleteCloudMatchDecision(outlet, platformOrderKey)
      setMatchDecisions((current) => {
        const next = { ...current }
        delete next[matchDecisionKey(outlet, platformOrderKey)]
        return next
      })
      return ''
    } catch (error) {
      console.error('Could not clear matching decision from Supabase:', error)
      return error instanceof Error ? error.message : 'Could not clear the matching decision from Supabase.'
    }
  }

  async function updateFoodCostRow(hash: string, rowIndex: number, update: FoodCostChange): Promise<string> {
    const report = savedImports.find((item) => item.hash === hash)
    if (!report) return 'Could not find this imported report in Supabase.'
    const updatedReport = {
      ...report,
      rows: report.rows.map((row, index) => index !== rowIndex ? row : {
        ...row,
        outlet: update.outlet,
        reference: update.item,
        details: update.variant,
        amountPaise: update.cost,
        date: update.effective || row.date,
      }),
    }
    return persistReport(updatedReport)
  }

  async function removeFoodCostRow(hash: string, rowIndex: number): Promise<string> {
    const report = savedImports.find((item) => item.hash === hash)
    if (!report) return 'Could not find this imported report in Supabase.'
    return persistReport({ ...report, rows: report.rows.filter((_, index) => index !== rowIndex) })
  }

  async function addManualFoodCost(row: ManualFoodCost): Promise<string> {
    try {
      await saveCloudManualFoodCost(row)
      setManualFoodCosts((current) => [...current, row])
      return ''
    } catch (error) {
      console.error('Could not save manual food cost in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save food cost to Supabase.'
    }
  }

  async function updateManualFoodCost(row: ManualFoodCost): Promise<string> {
    try {
      await saveCloudManualFoodCost(row)
      setManualFoodCosts((current) => current.map((item) => item.id === row.id ? row : item))
      return ''
    } catch (error) {
      console.error('Could not update manual food cost in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not update food cost in Supabase.'
    }
  }

  async function removeManualFoodCost(id: string): Promise<string> {
    try {
      await deleteCloudManualFoodCost(id)
      setManualFoodCosts((current) => current.filter((item) => item.id !== id))
      return ''
    } catch (error) {
      console.error('Could not remove manual food cost from Supabase:', error)
      return error instanceof Error ? error.message : 'Could not remove food cost from Supabase.'
    }
  }

  async function saveCashInward(date: string, state: CashInwardState): Promise<string> {
    try {
      await saveCloudCashInward(date, importedOutlets(savedImports), state)
      setCashState(state)
      return ''
    } catch (error) {
      console.error('Could not save cash inward in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save cash inward to Supabase.'
    }
  }

  async function addDailyExpense(expense: DailyExpense): Promise<string> {
    try {
      await saveCloudDailyExpense(expense)
      setDailyExpenses(await loadCloudDailyExpenses())
      return ''
    } catch (error) {
      console.error('Could not save daily expense in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save daily expense to Supabase.'
    }
  }

  async function removeDailyExpense(id: string): Promise<string> {
    try {
      await deleteCloudDailyExpense(id)
      setDailyExpenses((current) => current.filter((item) => item.id !== id))
      return ''
    } catch (error) {
      console.error('Could not remove daily expense from Supabase:', error)
      return error instanceof Error ? error.message : 'Could not remove daily expense from Supabase.'
    }
  }

  async function addMonthlyExpense(expense: MonthlyExpense): Promise<string> {
    try {
      await saveCloudMonthlyExpense(expense)
      setMonthlyExpenses(await loadCloudMonthlyExpenses())
      return ''
    } catch (error) {
      console.error('Could not save monthly expense in Supabase:', error)
      return error instanceof Error ? error.message : 'Could not save monthly expense to Supabase.'
    }
  }

  async function removeMonthlyExpense(id: string): Promise<string> {
    try {
      await deleteCloudMonthlyExpense(id)
      setMonthlyExpenses((current) => current.filter((item) => item.id !== id))
      return ''
    } catch (error) {
      console.error('Could not remove monthly expense from Supabase:', error)
      return error instanceof Error ? error.message : 'Could not remove monthly expense from Supabase.'
    }
  }

  function applyDateFilter() {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setDateFilterError('From date must be on or before To date.')
      return
    }
    setDateFilterError('')
    setAppliedDateRange({ from: dateFrom, to: dateTo })
  }

  if (authLoading) return <FlyWithUsLoader label="Checking your session" />
  if (!authed) return <Login email={email} password={password} setEmail={setEmail} setPassword={setPassword} error={authError} login={login} demo={!supabase} />

  const outletChoices = [...new Set([
    ...outlets,
    ...importedOutlets(savedImports),
    ...dailyExpenses.map((expense) => expense.outlet),
    ...monthlyExpenses.map((expense) => expense.outlet),
  ])].sort()

  return (
    <div className="app">
      <aside>
        <div className="brand"><img src="/brand/UntitledDesign(4).png" alt="Fly with Us Growth" /></div>
        <nav>{screens.map((item) => <button key={item} className={screen === item ? 'active' : ''} onClick={() => setScreen(item)}>{item}</button>)}</nav>
        <button className="logout" onClick={logout}>Sign out</button>
      </aside>
      <main>
        <Topbar
          from={dateFrom}
          to={dateTo}
          error={dateFilterError}
          onFromChange={setDateFrom}
          onToChange={setDateTo}
          onSearch={applyDateFilter}
          outlet={selectedOutlet}
          outletChoices={outletChoices}
          onOutletChange={setSelectedOutlet}
        />
        {dataLoading && <div className="storage-warning">Loading saved reports and cash inward from Supabase…</div>}
        {dataError && <div className="storage-warning">{dataError}</div>}
        {dataNotice && <div className="notice storage-warning">{dataNotice}</div>}
        {screen === 'Dashboard' && <Dashboard
          data={buildDashboardData({
            imports: savedImports,
            manualFoodCosts,
            dailyExpenses,
            monthlyExpenses,
            cashState,
            dateRange: appliedDateRange,
            outlet: selectedOutlet,
          })}
          dateRange={appliedDateRange}
          outlet={selectedOutlet}
        />}
        {screen === 'Uploads' && <Uploads imports={savedImports} outletMappings={outletMappings} onSave={saveImports} onRemoveSaved={removeSavedImport} disabled={dataLoading || Boolean(dataError)} />}
        {screen === 'Matching' && <Matching
          imports={savedImports}
          decisions={matchDecisions}
          onSaveDecision={saveMatchDecision}
          onClearDecision={clearMatchDecision}
          disabled={dataLoading || Boolean(dataError)}
        />}
        {screen === 'Food cost' && <FoodCost
          imports={savedImports}
          manualRows={manualFoodCosts}
          onAddManualRow={addManualFoodCost}
          onUpdateManualRow={updateManualFoodCost}
          onRemoveManualRow={removeManualFoodCost}
          onUpdateImportedRow={updateFoodCostRow}
          onRemoveImportedRow={removeFoodCostRow}
        />}
        {screen === 'Expenses' && <Expenses
          imports={savedImports}
          daily={dailyExpenses}
          monthly={monthlyExpenses}
          onAddDaily={addDailyExpense}
          onRemoveDaily={removeDailyExpense}
          onAddMonthly={addMonthlyExpense}
          onRemoveMonthly={removeMonthlyExpense}
          disabled={dataLoading || Boolean(dataError)}
        />}
        {screen === 'Cash Inward' && <CashInward imports={savedImports} cashState={cashState} onSave={saveCashInward} disabled={dataLoading || Boolean(dataError)} />}
        {screen === 'Tally' && <Tally imports={savedImports} cashState={cashState} />}
        {screen === 'Settings' && <Settings imports={savedImports} />}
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
        {demo && <div className="error">Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to use the app.</div>}
        <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={demo} /></label>
        <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={demo} /></label>
        {error && <div className="error">{error}</div>}
        <button type="submit" disabled={demo}>Sign in</button>
      </form>
    </div>
  )
}

function Topbar({
  from,
  to,
  error,
  outlet,
  outletChoices,
  onFromChange,
  onToChange,
  onSearch,
  onOutletChange,
}: {
  from: string
  to: string
  error: string
  outlet: string
  outletChoices: string[]
  onFromChange: (value: string) => void
  onToChange: (value: string) => void
  onSearch: () => void
  onOutletChange: (value: string) => void
}) {
  return (
    <header className="topbar">
      <div><label>Outlet<select value={outlet} onChange={(event) => onOutletChange(event.target.value)}><option>All outlets</option>{outletChoices.map((item) => <option key={item}>{item}</option>)}</select></label></div>
      <div className="date-filter">
        <label>From<input aria-label="From date" type="date" value={from} onChange={(event) => onFromChange(event.target.value)} /></label>
        <label>To<input aria-label="To date" type="date" value={to} onChange={(event) => onToChange(event.target.value)} /></label>
        <button type="button" onClick={onSearch}>Search</button>
        {error && <span className="warning-text" role="alert">{error}</span>}
      </div>
    </header>
  )
}

function Dashboard({ data, dateRange, outlet }: { data: DashboardData; dateRange: DateRange; outlet: string }) {
  const { rows, totals } = data
  const money = (value: number | null) => value === null ? 'Pending' : formatPaise(value)
  const pendingDays = rows.filter((row) => row.pending.length > 0).length
  const channels = [
    { key: 'orderloop', label: 'Orderloop' },
    { key: 'zomato', label: 'Zomato' },
    { key: 'swiggy', label: 'Swiggy' },
  ] as const
  const exportRows = rows.map((row) => ({
    Date: row.date,
    Outlet: row.outlet,
    'Orderloop payout': money(row.channels.orderloop.netPayoutPaise),
    'Zomato payout': money(row.channels.zomato.netPayoutPaise),
    'Swiggy payout': money(row.channels.swiggy.netPayoutPaise),
    'Food cost': money(row.foodCostPaise),
    Expenses: money(row.expensesPaise),
    'After food cost': money(row.afterFoodCostPaise),
    'After expenses': money(row.afterExpensesPaise),
    'Cash inward': money(row.cashInwardPaise),
    'Tally short/excess': money(row.tallyShortExcessPaise),
    Status: row.pending.length ? `Pending: ${row.pending.join('; ')}` : 'Complete',
  }))

  return (
    <section>
      <div className="page-heading">
        <div><h1>Dashboard</h1><p>{outlet} · {dateRange.from || 'any date'} to {dateRange.to || 'any date'}</p></div>
        {rows.length > 0 && <button onClick={() => exportCsv('pnl.csv', exportRows)}>Export CSV</button>}
      </div>
      <div className="cards">
        <Card title="Net payout" value={money(totals.netPayoutPaise)} />
        <Card title="After food cost" value={money(totals.afterFoodCostPaise)} />
        <Card title="After expenses" value={money(totals.afterExpensesPaise)} accent />
        <Card title="Pending days" value={String(pendingDays)} />
      </div>
      {data.swiggyAdsPending && <p className="warning-text">Swiggy Ads are not available in the saved report. Swiggy payout is provisional and uses order-level payouts only.</p>}
      {data.hasToingOrders && <p className="warning-text">This period includes Toing orders; they are not included in the Swiggy channel totals.</p>}

      <div className="table-card">
        <h2>Channel summary</h2>
        <table><thead><tr><th>Channel</th><th>Net payout</th><th>Subtotal</th><th>Net order value</th></tr></thead>
          <tbody>{channels.map(({ key, label }) => <tr key={key}>
            <th>{label}{totals.channels[key].payoutProvisional ? ' *' : ''}</th>
            <td>{money(totals.channels[key].netPayoutPaise)}</td>
            <td>{money(totals.channels[key].subtotalPaise)}</td>
            <td>{money(totals.channels[key].netOrderValuePaise)}</td>
          </tr>)}</tbody>
        </table>
        {data.swiggyAdsPending && <p className="data-note">* Provisional: Swiggy Ads were not detected, so they have not been deducted.</p>}
      </div>

      <div className="table-card">
        <h2>Costs, expenses and cash</h2>
        <table><thead><tr><th>Measure</th><th>Orderloop</th><th>Zomato</th><th>Swiggy</th><th>Total</th></tr></thead>
          <tbody>
            <tr><th>Food cost</th>{channels.map(({ key }) => <td key={key}>{money(totals.channelFoodCostPaise[key])}</td>)}<td>{money(totals.foodCostPaise)}</td></tr>
            <tr><th>Expenses</th><td colSpan={3}>Daily expenses + monthly fixed expenses allocated by calendar day</td><td>{money(totals.expensesPaise)}</td></tr>
            <tr><th>Cash inward</th><td colSpan={3}>Entered cash counts</td><td>{money(totals.cashInwardPaise)}</td></tr>
            <tr><th>Tally short / excess</th><td colSpan={3}>Cash inward less POS cash and reported cash expenses</td><td>{money(totals.tallyShortExcessPaise)}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="table-card">
        <h2>Top 10 items · selected range</h2>
        {!data.topItemsComplete
          ? <p className="data-note">Pending item quantities for the full selected range. {data.topItemsMissing.join('; ')}</p>
          : data.topItems.length === 0
            ? <p>No item sales found for this range.</p>
            : <table><thead><tr><th>Item</th><th>Orderloop qty</th><th>Zomato qty</th><th>Swiggy qty</th><th>Total qty</th></tr></thead>
              <tbody>{data.topItems.map((item) => <tr key={item.item}>
                <td>{item.item}</td><td>{item.orderloopQty}</td><td>{item.zomatoQty}</td><td>{item.swiggyQty}</td><td className="strong">{item.totalQty}</td>
              </tr>)}</tbody></table>}
      </div>

      <div className="table-card">
        <h2>Day-wise outlet summary</h2>
        <table><thead><tr>
          <th>Date</th><th>Outlet</th><th>Orderloop payout</th><th>Zomato payout</th><th>Swiggy payout</th>
          <th>Food cost</th><th>Expenses</th><th>After food cost</th><th>After expenses</th><th>Cash inward</th><th>Short / excess</th><th>Status</th>
        </tr></thead>
          <tbody>{rows.map((row) => <tr key={`${row.date}-${row.outlet}`}>
            <td>{row.date}</td><td>{row.outlet}</td>
            <td>{money(row.channels.orderloop.netPayoutPaise)}</td>
            <td>{money(row.channels.zomato.netPayoutPaise)}</td>
            <td>{money(row.channels.swiggy.netPayoutPaise)}</td>
            <td>{money(row.foodCostPaise)}</td><td>{money(row.expensesPaise)}</td>
            <td>{money(row.afterFoodCostPaise)}</td><td className="strong">{money(row.afterExpensesPaise)}</td>
            <td>{money(row.cashInwardPaise)}</td><td>{money(row.tallyShortExcessPaise)}</td>
            <td><span className={`badge ${row.pending.length ? 'pending' : 'ok'}`}>{row.pending.length ? `Pending: ${row.pending.slice(0, 2).join(', ')}${row.pending.length > 2 ? '…' : ''}` : 'Complete'}</span></td>
          </tr>)}</tbody>
        </table>
        {rows.length === 0 && <div className="empty-state">No saved report data for this outlet and date range. Add available files in Uploads; you do not need every platform report to save a day.</div>}
      </div>
    </section>
  )
}

function Card({ title, value, accent = false }: { title: string; value: string; accent?: boolean }) {
  return <div className={accent ? 'card accent' : 'card'}><span>{title}</span><strong>{value}</strong></div>
}

function Uploads({ imports, outletMappings, onSave, onRemoveSaved, disabled }: {
  imports: ParsedReport[]
  outletMappings: OutletPlatformMapping[]
  onSave: (reports: ParsedReport[]) => Promise<{ saved: number; error: string }>
  onRemoveSaved: (hash: string) => Promise<string>
  disabled: boolean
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
        const mappedOutlet = mappedOutletForReport(parsed, outletMappings)
        const report = mappedOutlet
          ? {
            ...parsed,
            outlet: mappedOutlet,
            rows: parsed.rows.map((row) => ({ ...row, outlet: mappedOutlet })),
          }
          : parsed
        next.push({ key: hash, fileName: file.name, report })
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Could not read this workbook.'
        next.push({ key: `${file.name}-${Date.now()}-${next.length}`, fileName: file.name, error: errorMessage })
      }
    }
    setPending((current) => [...current, ...next])
    setBusy(false)
  }

  async function saveSelected() {
    const reports = pending.flatMap((item) => item.report ? [item.report] : [])
    setBusy(true)
    setMessage('')
    try {
      const result = await onSave(reports)
      setMessage(result.error || `Saved ${result.saved} report file${result.saved === 1 ? '' : 's'} to Supabase. You can add missing platform reports later.`)
      if (result.saved) setPending((current) => current.filter((item) => !item.report || !reports.includes(item.report)))
    } finally {
      setBusy(false)
    }
  }

  async function removeSaved(hash: string, fileName: string) {
    if (!window.confirm(`Remove saved file "${fileName}" and exclude its data from the dashboard?`)) return
    setBusy(true)
    try {
      const error = await onRemoveSaved(hash)
      setMessage(error || `Removed ${fileName} from Supabase.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Uploads</h1><p>Add any reports available now; missing platform reports can be added later.</p></div></div>
      <div className="upload-instructions">
        <strong>1. Select one or more Excel reports</strong>
        <p>Supported reports: Orderloop register, item sales, by-channel, payment mode summary, cash movements, food cost template, Zomato settlement, and Swiggy/Toing settlement.</p>
        <p>Selected files are only staged until you press Save. Remove a wrong file before saving. Saving a partial set is allowed.</p>
        <p className="storage-note">Reports are saved to Supabase and are available across signed-in devices.</p>
        <input type="file" accept=".xlsx" multiple disabled={busy || disabled} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = '' }} />
      </div>
      {message && <div className="notice upload-message">{message}</div>}
      {busy && <div className="upload-card upload-loading"><FlyWithUsLoader fullscreen={false} size={220} label="Reading reports" /></div>}
      {pending.length > 0 && <>
        <div className="page-heading review-heading"><div><h2>2. Review before saving</h2><p>{pending.filter((item) => item.report).length} valid report(s); save even if other reports are not available yet. {outletMissing && 'Choose an outlet for each report before saving.'}</p></div><button disabled={busy || disabled || outletMissing || !pending.some((item) => item.report)} onClick={() => { void saveSelected() }}>Save selected files</button></div>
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
            <div>
              <strong>{item.fileName}</strong>
              <span>{reportLabel(item.reportType)} · {item.rows.length} extracted rows · {item.periodStart && item.periodEnd ? `${item.periodStart} to ${item.periodEnd}` : 'period not available'}</span>
              {item.reportType === 'swiggy-settlement' && item.warnings.map((warning) =>
                <span className="warning-text" key={warning}>{warning}</span>,
              )}
            </div>
            <button className="remove-button" disabled={busy || disabled} onClick={() => { void removeSaved(item.hash, item.fileName) }}>Remove saved file</button>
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
  const selectedOutlet = outlets.find((outlet) =>
    outlet.toLowerCase().replace(/[^a-z0-9]/g, '') === report.outlet.toLowerCase().replace(/[^a-z0-9]/g, ''),
  ) ?? ''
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
      {!selectedOutlet && <p className="warning-text">“{report.outlet}” is the restaurant name from the report, not a configured outlet. Select the matching outlet before saving.</p>}
      <p className="detected-columns"><strong>Restaurant ID:</strong> {report.restaurantId ?? 'Not included in this report; using outlet name when available.'}</p>
      <p className="detected-columns"><strong>Detected columns:</strong> {report.columns.join(' · ')}</p>
      {report.warnings.map((warning) => <p className="warning-text" key={warning}>{warning}</p>)}
      <div className="table-scroll">
        {report.reportType === 'payment-mode-summary'
          ? <table><thead><tr><th>Date</th><th>Outlet</th><th>POS (Card)</th><th>POS (Cash)</th><th>POS (UPI)</th><th>Mobile App</th><th>Swiggy</th><th>Toing</th><th>Zomato</th><th>Total</th></tr></thead>
            <tbody>{shownRows.map((row, index) => <tr key={`${row.date}-${row.outlet}-${index}`}>
              <td>{row.date ?? '—'}</td><td>{row.outlet || report.outlet}</td>
              {['POS (Card)', 'POS (Cash)', 'POS (UPI)', 'Mobile App (Online)', 'Swiggy', 'Toing', 'Zomato', 'Total'].map((field) =>
                <td key={field}>{formatPaise(parseMoneyToPaise(importedFieldValue(row.fields, field)) ?? 0)}</td>)}
            </tr>)}</tbody>
          </table>
          : <table><thead><tr><th>Date</th><th>Channel / type</th><th>Reference / item</th><th>Sales / net value</th><th>Payout</th><th>Amount / gross</th><th>Status / details</th></tr></thead>
            <tbody>{shownRows.map((row, index) => <tr key={`${row.reference}-${index}`}><td>{row.date ?? '—'}</td><td>{row.channel || '—'}</td><td>{row.reference || '—'}</td><td>{asMoney(row.salesPaise)}</td><td>{asMoney(row.payoutPaise)}</td><td>{asMoney(row.amountPaise)}</td><td>{row.status || row.details || '—'}</td></tr>)}</tbody>
          </table>}
      </div>
      {report.rows.length > shownRows.length && <p className="preview-count">Showing first {shownRows.length} of {report.rows.length} extracted rows.</p>}
    </div>
  )
}

function Matching({
  imports,
  decisions,
  onSaveDecision,
  onClearDecision,
  disabled,
}: {
  imports: ParsedReport[]
  decisions: Record<string, MatchReviewDecision>
  onSaveDecision: (outlet: string, platformOrderKey: string, orderloopOrderKey: string | null) => Promise<string>
  onClearDecision: (outlet: string, platformOrderKey: string) => Promise<string>
  disabled: boolean
}) {
  const [selectionOverrides, setSelectionOverrides] = useState<Record<string, string>>({})
  const [busyKey, setBusyKey] = useState('')
  const [error, setError] = useState('')
  const items = buildMatchReviewItems(imports, decisions)
  const matchedCount = items.filter((item) => item.matchStatus === 'matched').length
  const reviewCount = items.filter((item) => item.matchStatus === 'review').length
  const unmatchedCount = items.filter((item) => item.matchStatus === 'unmatched').length

  async function saveDecision(item: (typeof items)[number], orderloopKey: string | null) {
    setBusyKey(item.key)
    setError('')
    const message = await onSaveDecision(item.outlet, item.key, orderloopKey)
    if (message) setError(message)
    else setSelectionOverrides((current) => ({ ...current, [item.key]: orderloopKey ?? '' }))
    setBusyKey('')
  }

  async function clearDecision(item: (typeof items)[number]) {
    setBusyKey(item.key)
    setError('')
    const message = await onClearDecision(item.outlet, item.key)
    if (message) setError(message)
    else setSelectionOverrides((current) => {
      const next = { ...current }
      delete next[item.key]
      return next
    })
    setBusyKey('')
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Matching review</h1><p>Compare saved platform settlement orders with Orderloop bills for the same outlet and date.</p></div></div>
      {error && <div className="error">{error}</div>}
      <div className="card-grid">
        <Card title="Platform orders" value={String(items.length)} />
        <Card title="Matched" value={String(matchedCount)} />
        <Card title="Needs review" value={String(reviewCount)} accent />
        <Card title="Unmatched" value={String(unmatchedCount)} />
      </div>
      <p className="data-note">Matching compares net order value with Orderloop taxable value within ₹1. Canceled or failed platform orders are excluded. Review decisions are saved in Supabase.</p>
      {items.length === 0
        ? <div className="empty-state">No platform orders found. Upload and save a Zomato or Swiggy settlement report and an Orderloop bill register for matching.</div>
        : <div className="table-card"><table><thead><tr>
          <th>Outlet</th><th>Platform order</th><th>Platform</th><th>Date</th><th>Net order value</th><th>Orderloop bill</th><th>Status</th><th>Review action</th>
        </tr></thead><tbody>{items.map((item) => {
          const selection = selectionOverrides[item.key] ??
            (item.hasSavedDecision ? item.selectedOrderloopKey ?? '' : item.selectedOrderloopKey ?? item.suggestedOrderloopKey ?? '')
          const statusLabel = item.matchStatus === 'matched'
            ? item.hasSavedDecision ? 'Matched (reviewed)' : 'Matched automatically'
            : item.matchStatus === 'excluded'
              ? `Excluded${item.status ? `: ${item.status}` : ''}`
              : item.matchStatus === 'unmatched'
                ? 'Marked unmatched'
                : 'Needs review'
          return <tr key={item.key}>
            <td>{item.outlet || 'Unknown outlet'}</td>
            <td>{item.reference || '—'}</td>
            <td>{item.platform}</td>
            <td>{item.date ?? '—'}</td>
            <td>{item.amountPaise === null ? '—' : formatPaise(item.amountPaise)}</td>
            <td>
              <select
                aria-label={`Orderloop bill for ${item.reference}`}
                value={selection}
                disabled={disabled || busyKey === item.key || item.matchStatus === 'excluded'}
                onChange={(event) => setSelectionOverrides((current) => ({ ...current, [item.key]: event.target.value }))}
              >
                <option value="">Select a bill…</option>
                {item.orderloopCandidates.map((candidate) => (
                  <option key={candidate.key} value={candidate.key}>
                    {candidate.reference || 'Unnumbered bill'} · {candidate.amountPaise === null ? '—' : formatPaise(candidate.amountPaise)}
                  </option>
                ))}
              </select>
            </td>
            <td><span className={`badge ${item.matchStatus === 'matched' ? 'ok' : item.matchStatus === 'excluded' ? '' : 'pending'}`}>{statusLabel}</span></td>
            <td><div className="row-actions">
              <button className="small" disabled={disabled || busyKey === item.key || !selection || item.matchStatus === 'excluded'}
                onClick={() => { void saveDecision(item, selection) }}>Save match</button>
              <button className="small" disabled={disabled || busyKey === item.key || item.matchStatus === 'excluded'}
                onClick={() => { void saveDecision(item, null) }}>Mark unmatched</button>
              {item.hasSavedDecision && <button className="remove-button" disabled={disabled || busyKey === item.key}
                onClick={() => { void clearDecision(item) }}>Clear decision</button>}
            </div></td>
          </tr>
        })}</tbody></table></div>}
    </section>
  )
}

type FoodCostDisplayRow = FoodCostChange & {
  key: string
  source: string
  sourceHash?: string
  sourceIndex?: number
  manualId?: string
}

function FoodCost({
  imports,
  manualRows,
  onAddManualRow,
  onUpdateManualRow,
  onRemoveManualRow,
  onUpdateImportedRow,
  onRemoveImportedRow,
}: {
  imports: ParsedReport[]
  manualRows: ManualFoodCost[]
  onAddManualRow: (row: ManualFoodCost) => Promise<string>
  onUpdateManualRow: (row: ManualFoodCost) => Promise<string>
  onRemoveManualRow: (id: string) => Promise<string>
  onUpdateImportedRow: (hash: string, rowIndex: number, update: FoodCostChange) => Promise<string>
  onRemoveImportedRow: (hash: string, rowIndex: number) => Promise<string>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
  const outletChoices = [...new Set([...outlets, ...importedOutlets(imports)])]

  async function add(event: FormEvent) {
    event.preventDefault()
    const costRupees = Number(cost)
    if (!item.trim() || !outlet || !cost || !effective ||
      !Number.isFinite(costRupees) || costRupees < 0) {
      setError('Choose an outlet and effective date, and enter an item with a valid non-negative cost.')
      return
    }
    const row: ManualFoodCost = {
      id: crypto.randomUUID(),
      outlet,
      item: item.trim(),
      variant: variant.trim(),
      cost: rupeesToPaise(costRupees),
      effective,
    }
    setBusy(true)
    const saveError = await onAddManualRow(row)
    setBusy(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setError('')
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

  async function saveEdit(event: FormEvent) {
    event.preventDefault()
    const costRupees = Number(editCost)
    if (!editingKey || !editItem.trim() || !editOutlet || !editCost || !editEffective ||
      !Number.isFinite(costRupees) || costRupees < 0) {
      setError('Choose an outlet and effective date, and enter an item with a valid non-negative cost.')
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
    setBusy(true)
    const saveError = row.sourceHash && row.sourceIndex !== undefined
      ? await onUpdateImportedRow(row.sourceHash, row.sourceIndex, update)
      : row.manualId
        ? await onUpdateManualRow({ ...row, ...update, id: row.manualId })
        : 'Could not identify this food-cost entry.'
    setBusy(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setEditingKey('')
    setError('')
  }

  async function removeRow(row: FoodCostDisplayRow) {
    if (!window.confirm(`Remove food cost for "${row.item}"?`)) return
    setBusy(true)
    const saveError = row.sourceHash && row.sourceIndex !== undefined
      ? await onRemoveImportedRow(row.sourceHash, row.sourceIndex)
      : row.manualId
        ? await onRemoveManualRow(row.manualId)
        : 'Could not identify this food-cost entry.'
    setBusy(false)
    if (saveError) setError(saveError)
    if (editingKey === row.key) setEditingKey('')
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Food cost</h1><p>Imported and manually entered item costs; edit or remove rows below.</p></div></div>
      {error && <div className="error food-cost-error">{error}</div>}
      <form className="inline-form" onSubmit={(event) => { void add(event) }}>
        <select aria-label="Outlet for food cost" value={outlet} onChange={(event) => setOutlet(event.target.value)} required>
          <option value="">Select outlet</option>{outletChoices.map((name) => <option key={name}>{name}</option>)}
        </select>
        <input aria-label="Item name" placeholder="Item name" value={item} onChange={(event) => setItem(event.target.value)} required />
        <input aria-label="Variant" placeholder="Variant (optional)" value={variant} onChange={(event) => setVariant(event.target.value)} />
        <input aria-label="Cost in rupees" type="number" min="0" step="0.01" placeholder="Cost (Rs)" value={cost} onChange={(event) => setCost(event.target.value)} required />
        <input aria-label="Effective date" type="date" value={effective} onChange={(event) => setEffective(event.target.value)} required />
        <button disabled={busy}>Add cost</button>
      </form>
      {editingKey && <form className="inline-form food-cost-edit" onSubmit={(event) => { void saveEdit(event) }}>
        <select aria-label="Edit outlet" value={editOutlet} onChange={(event) => setEditOutlet(event.target.value)} required>
          <option value="">Select outlet</option>{outletChoices.map((name) => <option key={name}>{name}</option>)}
        </select>
        <input aria-label="Edit item name" value={editItem} onChange={(event) => setEditItem(event.target.value)} required />
        <input aria-label="Edit variant" placeholder="Variant" value={editVariant} onChange={(event) => setEditVariant(event.target.value)} />
        <input aria-label="Edit cost in rupees" type="number" min="0" step="0.01" value={editCost} onChange={(event) => setEditCost(event.target.value)} required />
        <input aria-label="Edit effective date" type="date" value={editEffective} onChange={(event) => setEditEffective(event.target.value)} required />
        <button disabled={busy}>Save changes</button>
        <button type="button" className="remove-button" onClick={() => setEditingKey('')}>Cancel</button>
      </form>}
      <div className="table-card"><table><thead><tr><th>Outlet</th><th>Item</th><th>Variant</th><th>Cost</th><th>Effective date</th><th>Source</th><th>Actions</th></tr></thead><tbody>{rows.map((row) => <tr key={row.key}>
        <td>{row.outlet}</td><td>{row.item}</td><td>{row.variant || '—'}</td><td>{formatPaise(row.cost)}</td><td>{row.effective || '—'}</td><td>{row.source}</td>
        <td><div className="row-actions"><button type="button" className="small" disabled={busy} onClick={() => startEdit(row)}>Edit</button><button type="button" className="remove-button" disabled={busy} onClick={() => { void removeRow(row) }}>Remove</button></div></td>
      </tr>)}</tbody></table>
        {rows.length === 0 && <p>No food-cost rows imported yet. Upload a labeled Food Cost workbook to preview and save its items.</p>}
      </div>
    </section>
  )
}

function Expenses({ imports, daily, monthly, onAddDaily, onRemoveDaily, onAddMonthly, onRemoveMonthly, disabled }: {
  imports: ParsedReport[]
  daily: DailyExpense[]
  monthly: MonthlyExpense[]
  onAddDaily: (expense: DailyExpense) => Promise<string>
  onRemoveDaily: (id: string) => Promise<string>
  onAddMonthly: (expense: MonthlyExpense) => Promise<string>
  onRemoveMonthly: (id: string) => Promise<string>
  disabled: boolean
}) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [outlet, setOutlet] = useState(outlets[0])
  const [date, setDate] = useState(today)
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [month, setMonth] = useState(today.slice(0, 7))
  const [category, setCategory] = useState('')
  const [monthlyAmount, setMonthlyAmount] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const outletChoices = [...new Set([...outlets, ...importedOutlets(imports), ...daily.map((row) => row.outlet), ...monthly.map((row) => row.outlet)])].sort()

  async function addDaily(event: FormEvent) {
    event.preventDefault()
    const amountPaise = parseMoneyToPaise(amount)
    if (!outlet || !date || !description.trim() || amountPaise === null || amountPaise < 0) {
      setError('Choose an outlet and date, enter a description, and enter a non-negative amount.')
      return
    }
    setBusy(true)
    try {
      const saveError = await onAddDaily({
        id: crypto.randomUUID(),
        outlet,
        date,
        description: description.trim(),
        amountPaise,
      })
      if (saveError) {
        setError(saveError)
        return
      }
      setDescription('')
      setAmount('')
      setError('')
    } finally {
      setBusy(false)
    }
  }

  async function addMonthly(event: FormEvent) {
    event.preventDefault()
    const amountPaise = parseMoneyToPaise(monthlyAmount)
    if (!outlet || !month || !category.trim() || amountPaise === null || amountPaise < 0) {
      setError('Choose an outlet and month, enter a category, and enter a non-negative amount.')
      return
    }
    setBusy(true)
    try {
      const saveError = await onAddMonthly({
        id: crypto.randomUUID(),
        outlet,
        month: `${month}-01`,
        category: category.trim(),
        amountPaise,
      })
      if (saveError) {
        setError(saveError)
        return
      }
      setCategory('')
      setMonthlyAmount('')
      setError('')
    } finally {
      setBusy(false)
    }
  }

  async function removeExpense(id: string, type: 'daily' | 'monthly') {
    if (!window.confirm('Remove this saved expense from Supabase?')) return
    setBusy(true)
    try {
      const removeError = type === 'daily' ? await onRemoveDaily(id) : await onRemoveMonthly(id)
      setError(removeError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="page-heading"><div><h1>Expenses</h1><p>Daily and monthly fixed expenses are saved to Supabase and allocated by outlet.</p></div></div>
      {error && <div className="error food-cost-error" role="alert">{error}</div>}
      {disabled && <p className="data-note">Waiting for Supabase data to finish loading.</p>}
      <div className="table-card">
        <h2>Add daily expense</h2>
        <form className="inline-form" onSubmit={(event) => { void addDaily(event) }}>
          <select aria-label="Daily expense outlet" value={outlet} onChange={(event) => setOutlet(event.target.value)}>{outletChoices.map((name) => <option key={name}>{name}</option>)}</select>
          <input aria-label="Daily expense date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          <input aria-label="Daily expense description" placeholder="Description" value={description} onChange={(event) => setDescription(event.target.value)} required />
          <input aria-label="Daily expense amount in rupees" type="number" min="0" step="0.01" placeholder="Amount (Rs)" value={amount} onChange={(event) => setAmount(event.target.value)} required />
          <button disabled={busy || disabled}>Save expense</button>
        </form>
        <table><thead><tr><th>Date</th><th>Outlet</th><th>Description</th><th>Amount</th><th>Action</th></tr></thead>
          <tbody>{daily.map((row) => <tr key={row.id}><td>{row.date}</td><td>{row.outlet}</td><td>{row.description}</td><td>{formatPaise(row.amountPaise)}</td>
            <td><button className="remove-button" disabled={busy || disabled} onClick={() => { void removeExpense(row.id, 'daily') }}>Remove</button></td></tr>)}</tbody>
        </table>
        {daily.length === 0 && <p>No manually saved daily expenses yet. Imported cash-movement expenses appear in dashboard/Tally calculations.</p>}
      </div>
      <div className="table-card">
        <h2>Add monthly fixed expense</h2>
        <form className="inline-form" onSubmit={(event) => { void addMonthly(event) }}>
          <select aria-label="Monthly expense outlet" value={outlet} onChange={(event) => setOutlet(event.target.value)}>{outletChoices.map((name) => <option key={name}>{name}</option>)}</select>
          <input aria-label="Fixed expense month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} required />
          <input aria-label="Fixed expense category" placeholder="Category (e.g. Rent)" value={category} onChange={(event) => setCategory(event.target.value)} required />
          <input aria-label="Monthly expense amount in rupees" type="number" min="0" step="0.01" placeholder="Monthly amount (Rs)" value={monthlyAmount} onChange={(event) => setMonthlyAmount(event.target.value)} required />
          <button disabled={busy || disabled}>Save fixed expense</button>
        </form>
        <table><thead><tr><th>Month</th><th>Outlet</th><th>Category</th><th>Monthly amount</th><th>Daily base</th><th>Action</th></tr></thead>
          <tbody>{monthly.map((row) => {
            const monthLabel = row.month.slice(0, 7)
            const [year, monthNumber] = monthLabel.split('-').map(Number)
            const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
            return <tr key={row.id}><td>{monthLabel}</td><td>{row.outlet}</td><td>{row.category}</td><td>{formatPaise(row.amountPaise)}</td><td>{formatPaise(Math.floor(row.amountPaise / days))}</td>
              <td><button className="remove-button" disabled={busy || disabled} onClick={() => { void removeExpense(row.id, 'monthly') }}>Remove</button></td></tr>
          })}</tbody>
        </table>
        {monthly.length === 0 && <p>No monthly fixed expenses saved. The dashboard keeps expense-adjusted profit Pending until a daily and monthly expense source is available.</p>}
        <p className="data-note">Monthly amounts are spread across the calendar days of that month; leftover paise are assigned one by one so the monthly total reconciles exactly.</p>
      </div>
    </section>
  )
}

function importedFieldValue(fields: string[], label: string): string {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const expected = normalize(label)
  const field = fields.find((value) => {
    const separator = value.indexOf(':')
    return separator >= 0 && normalize(value.slice(0, separator)) === expected
  })
  return field ? field.slice(field.indexOf(':') + 1).trim() : ''
}

function importedFieldAmount(row: ParsedReport['rows'][number], label: string): number {
  return parseMoneyToPaise(importedFieldValue(row.fields, label)) ?? 0
}

function paymentModeRows(imports: ParsedReport[]): Map<string, ParsedReport['rows'][number]> {
  const rows = new Map<string, ParsedReport['rows'][number]>()
  for (const report of imports.filter((item) => item.reportType === 'payment-mode-summary')) {
    for (const row of report.rows) {
      if (row.date && row.outlet) rows.set(cashInwardKey(row.date, row.outlet), row)
    }
  }
  return rows
}

function cashExpenseFor(imports: ParsedReport[], date: string, outlet: string): number | null {
  const reports = imports.filter((report) => report.reportType === 'cash-movements')
  const hasCoverage = reports.some((report) =>
    report.periodStart && report.periodEnd &&
    date >= report.periodStart && date <= report.periodEnd &&
    (report.outlet === outlet || report.rows.some((row) => row.outlet === outlet)),
  )
  if (!hasCoverage) return null
  return reports.flatMap((report) => report.rows)
    .filter((row) => row.date === date && row.outlet === outlet && row.channel.toLowerCase() === 'expense')
    .reduce((sum, row) => sum + (row.amountPaise ?? 0), 0)
}

function latestRestaurantId(imports: ParsedReport[], outlet: string): string | null {
  return imports.find((report) => report.outlet === outlet && report.restaurantId)?.restaurantId ?? null
}

function CashInward({ imports, cashState, onSave, disabled }: {
  imports: ParsedReport[]
  cashState: CashInwardState
  onSave: (date: string, state: CashInwardState) => Promise<string>
  disabled: boolean
}) {
  const { values, denominations } = cashState
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [date, setDate] = useState(() => latestPaymentModeDate(imports) || latestImportedDate(imports))
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const availableOutlets = importedOutlets(imports)

  function changeDate(next: string) {
    setDate(next)
    setMessage('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!date) {
      setError('Choose a date before saving cash inward.')
      return
    }
    const next: CashInwardState = {
      values: { ...values },
      denominations: { ...denominations },
    }
    for (const outlet of availableOutlets) {
      const key = cashInwardKey(date, outlet)
      const savedCounts = denominations[key]
      const counts: Record<string, number> = {}
      let hasCounts = Boolean(savedCounts)
      for (const denomination of cashDenominations) {
        const denominationKey = `${key}|${denomination}`
        const rawCount = drafts[denominationKey] ?? (savedCounts?.[denomination] === undefined
          ? ''
          : String(savedCounts[denomination]))
        if (rawCount.trim()) hasCounts = true
        if (!rawCount.trim() && !savedCounts) continue
        if (rawCount.trim() && !/^\d+$/.test(rawCount)) {
          setError(`Enter a whole number of ₹${denomination} notes or coins for ${outlet}.`)
          return
        }
        const count = rawCount.trim() ? Number(rawCount) : 0
        counts[String(denomination)] = count
      }
      if (hasCounts) {
        const totalPaise = denominationCountsToPaise(counts)
        if (totalPaise === null) {
          setError(`The cash count for ${outlet} is invalid or too large.`)
          return
        }
        next.values[key] = totalPaise
        next.denominations[key] = counts
      } else if (values[key] === undefined) {
        delete next.values[key]
      }
    }
    setSaving(true)
    try {
      const saveError = await onSave(date, next)
      if (saveError) {
        setError(saveError)
        return
      }
      setDrafts({})
      setError('')
      setMessage(`Cash inward saved to Supabase for ${date}.`)
    } finally {
      setSaving(false)
    }
  }

  const latestDate = latestPaymentModeDate(imports) || latestImportedDate(imports)
  return (
    <section>
      <div className="page-heading"><div><h1>Cash Inward</h1><p>Enter actual cash counted for each outlet and date.</p></div></div>
      <div className="cash-date-tools">
        <label>Select date<input aria-label="Cash inward date" type="date" value={date} onChange={(event) => changeDate(event.target.value)} /></label>
        <button type="button" className="remove-button" onClick={() => changeDate(latestDate)} disabled={!latestDate}>Reset this date to uploaded data</button>
      </div>
      {error && <div className="error">{error}</div>}
      {message && <div className="notice">{message}</div>}
      {availableOutlets.length === 0
        ? <div className="empty-state">Upload a report with an outlet name before entering cash inward.</div>
        : <form onSubmit={(event) => { void save(event) }}>
            {availableOutlets.map((outlet) => {
                const key = cashInwardKey(date, outlet)
                const savedCounts = denominations[key]
                const counts = cashDenominations.map((denomination) => {
                  const rawCount = drafts[`${key}|${denomination}`] ??
                    (savedCounts?.[denomination] === undefined ? '' : String(savedCounts[denomination]))
                  return { denomination, rawCount }
                })
                const hasDraftCounts = counts.some(({ rawCount }) => rawCount !== '')
                const enteredCounts: Record<string, number> = {}
                let validCounts = true
                for (const { denomination, rawCount } of counts) {
                  if (!rawCount) continue
                  if (!/^\d+$/.test(rawCount)) {
                    validCounts = false
                    break
                  }
                  enteredCounts[String(denomination)] = Number(rawCount)
                }
                const calculatedPaise = validCounts ? denominationCountsToPaise(enteredCounts) : null
                const totalPaise = hasDraftCounts || savedCounts
                  ? calculatedPaise
                  : values[key] ?? null
                return <div className="table-card" key={outlet}>
                  <h2>{outlet}</h2>
                  {values[key] !== undefined && !savedCounts && !hasDraftCounts &&
                    <p className="data-note">Previously saved amount: {formatPaise(values[key])}. Enter counts to replace it.</p>}
                  <div className="denomination-grid">
                    {counts.map(({ denomination, rawCount }) =>
                      <label className="denomination" key={denomination}>
                        <span>₹{denomination} ×</span>
                        <input
                          aria-label={`Count of ₹${denomination} for ${outlet}`}
                          type="number"
                          min="0"
                          step="1"
                          value={rawCount}
                          onChange={(event) => setDrafts((old) => ({
                            ...old,
                            [`${key}|${denomination}`]: event.target.value,
                          }))}
                        />
                      </label>,
                    )}
                  </div>
                  <p className="cash-inward-total">
                    Total: <strong>{totalPaise === null ? 'Enter valid denomination counts' : formatPaise(totalPaise)}</strong>
                  </p>
                </div>
              })}
            <button type="submit" disabled={saving || disabled}>Save cash inward</button>
          </form>}
    </section>
  )
}

function Tally({ imports, cashState }: { imports: ParsedReport[]; cashState: CashInwardState }) {
  const [date, setDate] = useState(() => latestPaymentModeDate(imports) || latestImportedDate(imports))
  const [downloadRange, setDownloadRange] = useState<'day' | 'period'>('day')
  const [dateError, setDateError] = useState('')
  const availableOutlets = importedOutlets(imports)
  const modeRows = paymentModeRows(imports)
  const modeDates = [...new Set([...modeRows.keys()].map((key) => key.split('|')[0]))].sort()
  const latestDate = modeDates.at(-1) ?? ''
  const selectedModeRows = new Map(availableOutlets.map((outlet) => [
    outlet,
    modeRows.get(cashInwardKey(date, outlet)),
  ]))
  const expenseValues = new Map(availableOutlets.map((outlet) => [
    outlet,
    date ? cashExpenseFor(imports, date, outlet) : null,
  ]))
  const cashSales = new Map(availableOutlets.map((outlet) => [
    outlet,
    selectedModeRows.get(outlet)
      ? importedFieldAmount(selectedModeRows.get(outlet)!, 'POS (Cash)')
      : null,
  ]))
  const outletsWithUnreportedExpenses = availableOutlets.filter((outlet) =>
    cashSales.get(outlet) !== null && expenseValues.get(outlet) === null,
  )
  const netCash = new Map(availableOutlets.map((outlet) => {
    const sales = cashSales.get(outlet)
    const expenses = expenseValues.get(outlet)
    return [outlet, sales !== null && sales !== undefined
      ? sales - (expenses ?? 0)
      : null]
  }))

  function changeDate(next: string) {
    setDate(next)
    setDateError('')
  }

  function tallyExportRows(dates: string[]) {
    return dates.flatMap((selected) => availableOutlets.map((outlet) => {
      const row = modeRows.get(cashInwardKey(selected, outlet))
      const expenses = cashExpenseFor(imports, selected, outlet)
      const cash = row ? importedFieldAmount(row, 'POS (Cash)') : null
      const net = cash !== null ? cash - (expenses ?? 0) : null
      const inward = cashState.values[cashInwardKey(selected, outlet)] ?? null
      const difference = cashShortExcessPaise(inward, cash, expenses)
      return {
        Date: selected,
        Outlet: outlet,
        'POS (Card)': row ? formatPaise(importedFieldAmount(row, 'POS (Card)')) : '—',
        'POS (Cash)': cash === null ? '—' : formatPaise(cash),
        'POS (UPI)': row ? formatPaise(importedFieldAmount(row, 'POS (UPI)')) : '—',
        'Mobile App (Online)': row ? formatPaise(importedFieldAmount(row, 'Mobile App (Online)')) : '—',
        Swiggy: row ? formatPaise(importedFieldAmount(row, 'Swiggy')) : '—',
        Toing: row ? formatPaise(importedFieldAmount(row, 'Toing')) : '—',
        Zomato: row ? formatPaise(importedFieldAmount(row, 'Zomato')) : '—',
        'Total Sales': row ? formatPaise(row.amountPaise ?? 0) : '—',
        'Cash Expenses': expenses === null ? '—' : formatPaise(expenses),
        'Net Cash': net === null ? '—' : formatPaise(net),
        'Cash Inward': inward === null ? '—' : formatPaise(inward),
        'Short / Excess': difference === null ? '—' : formatPaise(difference),
        'Cash expense coverage': expenses === null ? 'Not uploaded for date/outlet' : 'Reported',
      }
    }))
  }

  const lines: { label: string; tone?: string; amount: (outlet: string) => number | null }[] = [
    { label: 'POS (Card)', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'POS (Card)') : null },
    { label: 'POS (Cash)', amount: (outlet) => cashSales.get(outlet) ?? null },
    { label: 'POS (UPI)', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'POS (UPI)') : null },
    { label: 'Mobile App (Online)', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'Mobile App (Online)') : null },
    { label: 'Swiggy', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'Swiggy') : null },
    { label: 'Toing', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'Toing') : null },
    { label: 'Zomato', amount: (outlet) => selectedModeRows.get(outlet) ? importedFieldAmount(selectedModeRows.get(outlet)!, 'Zomato') : null },
    { label: 'Total Sales', tone: 'tally-total', amount: (outlet) => selectedModeRows.get(outlet)?.amountPaise ?? null },
    { label: 'Cash Sales', tone: 'tally-cash', amount: (outlet) => cashSales.get(outlet) ?? null },
    { label: 'Less: Cash Expenses', tone: 'tally-expense', amount: (outlet) => expenseValues.get(outlet) ?? null },
    {
      label: outletsWithUnreportedExpenses.length ? 'Net Cash*' : 'Net Cash',
      tone: 'tally-net',
      amount: (outlet) => netCash.get(outlet) ?? null,
    },
    { label: 'Cash Inward', tone: 'tally-inward', amount: (outlet) => cashState.values[cashInwardKey(date, outlet)] ?? null },
    {
      label: outletsWithUnreportedExpenses.length ? 'Short / Excess*' : 'Short / Excess',
      tone: 'tally-difference',
      amount: (outlet) => {
        const inward = cashState.values[cashInwardKey(date, outlet)]
        const cash = cashSales.get(outlet)
        const expenses = expenseValues.get(outlet)
        return cashShortExcessPaise(inward ?? null, cash ?? null, expenses ?? null)
      },
    },
  ]

  return (
    <section>
      <div className="page-heading">
        <div><p className="eyebrow">Daily cash reconciliation</p><h1>Tally</h1></div>
        <div className="download-tools"><label>Download period<select value={downloadRange} onChange={(event) => {
          if (event.target.value === 'day' || event.target.value === 'period') setDownloadRange(event.target.value)
        }}><option value="day">Selected day</option><option value="period">Uploaded period</option></select></label>
          <button type="button" onClick={() => exportCsv('cash-tally.csv', tallyExportRows(downloadRange === 'day' ? [date] : modeDates))} disabled={!date && downloadRange === 'day'}>Download</button>
        </div>
      </div>
      <div className="cash-date-tools">
        <label>Select date<input aria-label="Tally date" type="date" value={date} onChange={(event) => changeDate(event.target.value)} /></label>
        <button type="button" className="remove-button" onClick={() => changeDate(latestDate)} disabled={!latestDate}>Reset this date to uploaded data</button>
      </div>
      {dateError && <div className="error">{dateError}</div>}
      {outletsWithUnreportedExpenses.length > 0 &&
        <p className="data-note">
          * Cash-movement expenses are unavailable for {outletsWithUnreportedExpenses.join(', ')} on this date.
          Their Net Cash and Short / Excess compare Cash Inward with POS (Cash) only; upload the cash-movement report for an expense-adjusted tally.
        </p>}
      {availableOutlets.length === 0
        ? <div className="empty-state">Upload payment mode data to populate outlet columns in the tally.</div>
        : <>
            {!selectedModeRows.size || ![...selectedModeRows.values()].some(Boolean)
              ? <p className="data-note">No uploaded sales rows found for {date || 'the selected date'}. Upload a Payment Mode Summary to populate sales.</p>
              : null}
            <div className="table-card reconciliation-table"><table>
              <thead><tr><th>Payment Receipt Mode</th>{availableOutlets.map((outlet) => <th key={outlet}>{outlet}{latestRestaurantId(imports, outlet) && <small>Restaurant ID: {latestRestaurantId(imports, outlet)}</small>}</th>)}</tr></thead>
              <tbody>{lines.map((line) => <tr className={line.tone ?? ''} key={line.label}><th>{line.label}</th>{availableOutlets.map((outlet) => {
                const amount = line.amount(outlet)
                return <td key={outlet}>{amount === null ? '—' : formatPaise(amount)}</td>
              })}</tr>)}</tbody>
            </table></div>
          </>}
    </section>
  )
}

function Settings({ imports }: { imports: ParsedReport[] }) {
  const [royalty, setRoyalty] = useState('4')
  const [gst, setGst] = useState('5')
  const detectedOutlets = importedOutlets(imports)
  return (
    <section><div className="page-heading"><div><h1>Settings</h1><p>Mappings, users and P&L rules</p></div></div>
      <div className="settings-grid">
        <div className="table-card"><h2>Outlet IDs detected from uploads</h2><table><thead><tr><th>Outlet</th><th>Source report</th><th>Restaurant ID</th></tr></thead><tbody>{detectedOutlets.map((outlet) => {
          const report = imports.find((item) => item.outlet === outlet && item.restaurantId)
          return <tr key={outlet}><td>{outlet}</td><td>{report ? reportLabel(report.reportType) : 'No ID field in uploaded reports'}</td><td>{report?.restaurantId ?? '—'}</td></tr>
        })}</tbody></table>
          {detectedOutlets.length === 0 && <p>Upload a report to detect outlet names and any restaurant IDs included in its labeled columns. IDs are not guessed.</p>}
        </div>
        <div className="table-card"><h2>P&L settings</h2><label>Royalty %<input type="number" value={royalty} onChange={(event) => setRoyalty(event.target.value)} /></label><label>GST % (revenue ex-GST)<input type="number" value={gst} onChange={(event) => setGst(event.target.value)} /></label><label>Royalty base<select><option>Net sales ex-GST</option></select></label><button onClick={() => alert(`Saved: royalty ${royalty}%, GST ${gst}%`)}>Save settings</button></div>
        <div className="table-card"><h2>Users & roles</h2><table><thead><tr><th>User</th><th>Role</th><th>Outlets</th></tr></thead><tbody><tr><td>admin@example.com</td><td>Owner/admin</td><td>All outlets</td></tr><tr><td>manager@example.com</td><td>Outlet manager</td><td>Prahladnagar</td></tr></tbody></table></div>
      </div>
    </section>
  )
}

export default App
