import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import { supabase } from './lib/supabase'
import { detectExcelTables, sha256 } from './lib/parsers'
import { formatPaise, rupeesToPaise } from './lib/money'
import { matchPlatformOrder } from './lib/match'
import { exportCsv } from './lib/exportCsv'

type Screen = 'Dashboard' | 'Uploads' | 'Matching' | 'Food cost' | 'Expenses' | 'Cash tally' | 'Settings'

const outlets = ['Prahladnagar', 'Bodakdev']
const screens: Screen[] = ['Dashboard', 'Uploads', 'Matching', 'Food cost', 'Expenses', 'Cash tally', 'Settings']

function App() {
  const [authed, setAuthed] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [screen, setScreen] = useState<Screen>('Dashboard')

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

  if (!authed) return <Login email={email} password={password} setEmail={setEmail} setPassword={setPassword} error={authError} login={login} demo={!supabase} />

  return (
    <div className="app">
      <aside>
        <div className="brand">Flywithus</div>
        <nav>{screens.map((item) => <button key={item} className={screen === item ? 'active' : ''} onClick={() => setScreen(item)}>{item}</button>)}</nav>
        <button className="logout" onClick={logout}>Sign out</button>
      </aside>
      <main>
        <Topbar />
        {screen === 'Dashboard' && <Dashboard />}
        {screen === 'Uploads' && <Uploads />}
        {screen === 'Matching' && <Matching />}
        {screen === 'Food cost' && <FoodCost />}
        {screen === 'Expenses' && <Expenses />}
        {screen === 'Cash tally' && <CashTally />}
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
        <h1>Flywithus</h1>
        <p>Restaurant sales & profit</p>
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

function Dashboard() {
  const rows = [
    { date: '2026-12-13', outlet: 'Prahladnagar', direct: 128400, zomato: 74200, swiggy: 69500, cost: 118000, expenses: 39000, royalty: 10860, profit: 32540, status: 'Complete' },
    { date: '2026-12-12', outlet: 'Prahladnagar', direct: 119300, zomato: 0, swiggy: 65400, cost: 110000, expenses: 39000, royalty: 7372, profit: 28328, status: 'Pending platform data' },
  ]
  return (
    <section>
      <div className="page-heading"><div><h1>Dashboard</h1><p>Day-wise final profit</p></div><button onClick={() => exportCsv('pnl.csv', rows.map((row) => ({ ...row, profit: formatPaise(row.profit) })))}>Export CSV</button></div>
      <div className="cards">
        <Card title="Net sales" value={formatPaise(387300)} />
        <Card title="Food cost" value={formatPaise(228000)} />
        <Card title="Expenses" value={formatPaise(78000)} />
        <Card title="Final profit" value={formatPaise(60868)} accent />
      </div>
      <div className="table-card"><table><thead><tr><th>Date</th><th>Outlet</th><th>Direct</th><th>Zomato</th><th>Swiggy</th><th>Food cost</th><th>Expenses</th><th>Royalty</th><th>Profit</th><th>Status</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.date}><td>{row.date}</td><td>{row.outlet}</td><td>{formatPaise(row.direct)}</td><td>{formatPaise(row.zomato)}</td><td>{formatPaise(row.swiggy)}</td><td>{formatPaise(row.cost)}</td><td>{formatPaise(row.expenses)}</td><td>{formatPaise(row.royalty)}</td><td className="strong">{formatPaise(row.profit)}</td><td><span className={row.status === 'Complete' ? 'badge ok' : 'badge pending'}>{row.status}</span></td></tr>)}</tbody>
      </table></div>
    </section>
  )
}

function Card({ title, value, accent = false }: { title: string; value: string; accent?: boolean }) {
  return <div className={accent ? 'card accent' : 'card'}><span>{title}</span><strong>{value}</strong></div>
}

function Uploads() {
  const [history, setHistory] = useState<{ name: string; hash: string; status: string }[]>([])
  const [message, setMessage] = useState('')
  async function upload(kind: string, file?: File) {
    if (!file) return
    setMessage(`Inspecting ${kind}: ${file.name}`)
    const hash = await sha256(file)
    const duplicate = history.some((item) => item.hash === hash)
    if (duplicate) { setMessage('Duplicate ignored: this file hash was already imported.'); return }
    setHistory((items) => [{ name: `${kind} - ${file.name}`, hash, status: 'Imported' }, ...items])
    setMessage(`Imported ${kind}. Hash ${hash.slice(0, 12)}...`)
  }
  async function detect(file?: File) {
    if (!file) return
    const tables = await detectExcelTables(file)
    setMessage(tables.length ? tables.map((table) => `${table.sheet}: ${table.headers.join(', ') || 'no headers detected'}`).join('\n') : 'No sheets found')
  }
  const kinds = ['Orderloop daily', 'Zomato weekly', 'Swiggy weekly', 'Swiggy ads', 'Fixed food cost', 'Variable food cost']
  return (
    <section>
      <div className="page-heading"><div><h1>Uploads</h1><p>Import source reports and food cost files</p></div></div>
      <div className="upload-grid">{kinds.map((kind) => <div className="upload-card" key={kind}><h3>{kind}</h3><p>XLSX or CSV</p><input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => upload(kind, event.target.files?.[0])} /></div>)}</div>
      <div className="upload-card detect"><h3>Inspect workbook columns</h3><input type="file" accept=".xlsx,.xls" onChange={(event) => detect(event.target.files?.[0])} /><pre>{message}</pre></div>
      <div className="table-card"><h2>Import history</h2><table><thead><tr><th>File</th><th>Hash</th><th>Status</th></tr></thead><tbody>{history.map((item) => <tr key={item.hash}><td>{item.name}</td><td>{item.hash.slice(0, 12)}</td><td><span className="badge ok">{item.status}</span></td></tr>)}</tbody></table></div>
    </section>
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

function FoodCost() {
  const [rows, setRows] = useState([
    { item: 'Cheese Pizza', variant: 'Regular', cost: 18000, effective: '2026-12-01', source: 'Fixed' },
    { item: 'Paneer Pizza', variant: 'Regular', cost: 22000, effective: '2026-12-01', source: 'Variable' },
  ])
  const [item, setItem] = useState('')
  const [cost, setCost] = useState('')
  function add(event: FormEvent) {
    event.preventDefault()
    if (!item || !cost) return
    setRows((old) => [...old, { item, variant: 'Regular', cost: rupeesToPaise(Number(cost)), effective: new Date().toISOString().slice(0, 10), source: 'Fixed' }])
    setItem(''); setCost('')
  }
  return (
    <section><div className="page-heading"><div><h1>Food cost</h1><p>Effective-dated product costs</p></div></div>
      <form className="inline-form" onSubmit={add}><input placeholder="Item name" value={item} onChange={(event) => setItem(event.target.value)} /><input type="number" min="0" step="0.01" placeholder="Cost (Rs)" value={cost} onChange={(event) => setCost(event.target.value)} /><button>Add cost</button></form>
      <div className="table-card"><table><thead><tr><th>Item</th><th>Variant</th><th>Cost</th><th>Effective date</th><th>Source</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.item}-${index}`}><td>{row.item}</td><td>{row.variant}</td><td>{formatPaise(row.cost)}</td><td>{row.effective}</td><td>{row.source}</td></tr>)}</tbody></table></div>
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

function CashTally() {
  const denominations = [500, 200, 100, 50, 20, 10, 5, 2, 1]
  const [counts, setCounts] = useState<Record<number, number>>({})
  const total = denominations.reduce((sum, denomination) => sum + rupeesToPaise(denomination * (counts[denomination] ?? 0)), 0)
  const orderloopCash = rupeesToPaise(1803)
  const otherSource = rupeesToPaise(1798)
  return (
    <section><div className="page-heading"><div><h1>Cash inward & tally</h1><p>Enter the number of notes or coins</p></div></div>
      <div className="tally-grid"><div className="table-card"><h2>Denominations</h2>{denominations.map((denomination) => <label className="denomination" key={denomination}><span>Rs {denomination}</span><input type="number" min="0" value={counts[denomination] ?? ''} onChange={(event) => setCounts((old) => ({ ...old, [denomination]: Number(event.target.value) }))} /></label>)}</div>
      <div className="table-card tally"><h2>Tally</h2><div><span>Entered cash inward</span><strong>{formatPaise(total)}</strong></div><div><span>Orderloop cash sales</span><strong>{formatPaise(orderloopCash)}</strong></div><div><span>Second source value</span><strong>{formatPaise(otherSource)}</strong></div><div className={total === orderloopCash ? 'matched-row' : 'mismatch-row'}><span>Difference</span><strong>{formatPaise(total - orderloopCash)}</strong></div></div></div>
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
