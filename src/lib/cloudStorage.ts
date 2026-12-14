import { supabase } from './supabase'
import { normalizeSavedReports } from './imports'
import type { OutletPlatformMapping, ParsedReport } from './imports'
import { matchDecisionKey, type MatchReviewDecision } from './match'

export type CashInwardState = {
  values: Record<string, number>
  denominations: Record<string, Record<string, number>>
}

export type ManualFoodCost = {
  id: string
  outlet: string
  item: string
  variant: string
  cost: number
  effective: string
}

export type DailyExpense = {
  id: string
  outlet: string
  date: string
  description: string
  amountPaise: number
}

export type MonthlyExpense = {
  id: string
  outlet: string
  month: string
  category: string
  amountPaise: number
}

type OutletRow = { id: string; name: string }

function client() {
  if (!supabase) throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  return supabase
}

function normalizeOutlet(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function validateReport(value: unknown): value is ParsedReport {
  if (!value || typeof value !== 'object') return false
  const report = value as Record<string, unknown>
  return typeof report.hash === 'string' &&
    typeof report.fileName === 'string' &&
    typeof report.reportType === 'string' &&
    typeof report.outlet === 'string' &&
    Array.isArray(report.rows) &&
    Array.isArray(report.columns) &&
    Array.isArray(report.warnings)
}

async function outletLookup(): Promise<Map<string, OutletRow>> {
  const { data, error } = await client().from('outlets').select('id,name').eq('is_active', true)
  if (error) throw new Error(`Could not load outlets from Supabase: ${error.message}`)
  const outlets = new Map((data as OutletRow[]).map((outlet) => [normalizeOutlet(outlet.name), outlet]))
  if (!outlets.size) {
    throw new Error('No active outlets are visible to this account. Add an owner_admin profile or assign this user to an outlet in user_outlets.')
  }
  return outlets
}

export async function loadCloudOutletMappings(): Promise<OutletPlatformMapping[]> {
  const { data: outletData, error: outletError } = await client()
    .from('outlets')
    .select('id,name')
    .eq('is_active', true)
  if (outletError) throw new Error(`Could not load outlets for restaurant-ID mapping: ${outletError.message}`)
  const outlets = outletData as OutletRow[]
  if (!outlets.length) return []

  const { data: mappingData, error: mappingError } = await client()
    .from('outlet_platform_ids')
    .select('outlet_id,orderloop_id,zomato_res_id,swiggy_rid')
    .in('outlet_id', outlets.map((outlet) => outlet.id))
  if (mappingError) throw new Error(`Could not load restaurant-ID mappings from Supabase: ${mappingError.message}`)
  const mappingsByOutlet = new Map((mappingData ?? []).map((rawRow) => {
    const row = rawRow as {
      outlet_id: string
      orderloop_id: string | null
      zomato_res_id: string | null
      swiggy_rid: string | null
    }
    return [row.outlet_id, row] as const
  }))
  return outlets.map((outlet) => {
    const mapping = mappingsByOutlet.get(outlet.id)
    return {
      outlet: outlet.name,
      orderloopId: mapping?.orderloop_id ?? null,
      zomatoResId: mapping?.zomato_res_id ?? null,
      swiggyRid: mapping?.swiggy_rid ?? null,
    }
  })
}

export async function loadCloudReports(): Promise<ParsedReport[]> {
  const { data, error } = await client()
    .from('import_files')
    .select('parsed_data')
    .not('parsed_data', 'is', null)
    .eq('status', 'saved')
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Could not load uploaded reports from Supabase: ${error.message}`)

  const reports = (data ?? []).flatMap((row) => {
    const report = (row as { parsed_data: unknown }).parsed_data
    if (!validateReport(report)) {
      console.error('Skipping a malformed parsed report record from Supabase.')
      return []
    }
    return [report]
  })
  return normalizeSavedReports(reports)
}

export async function saveCloudReports(reports: ParsedReport[], userId: string): Promise<void> {
  const outlets = await outletLookup()
  const rows = reports.map((report) => {
    const outlet = outlets.get(normalizeOutlet(report.outlet))
    if (!outlet) {
      throw new Error(`Outlet "${report.outlet}" is not configured in Supabase. Add or map this outlet before saving the report.`)
    }
    return {
      outlet_id: outlet.id,
      import_type: report.reportType,
      file_hash: report.hash,
      file_name: report.fileName,
      status: 'saved',
      error: null,
      created_by: userId,
      parsed_data: report,
    }
  })
  if (!rows.length) return

  const { error } = await client()
    .from('import_files')
    .upsert(rows, { onConflict: 'outlet_id,import_type,file_hash' })
  if (error) throw new Error(`Could not save uploaded reports to Supabase: ${error.message}`)
}

export async function deleteCloudReport(report: ParsedReport): Promise<void> {
  const outlets = await outletLookup()
  const outlet = outlets.get(normalizeOutlet(report.outlet))
  if (!outlet) throw new Error(`Outlet "${report.outlet}" is not configured in Supabase.`)

  const { error } = await client()
    .from('import_files')
    .delete()
    .eq('outlet_id', outlet.id)
    .eq('import_type', report.reportType)
    .eq('file_hash', report.hash)
  if (error) throw new Error(`Could not remove the report from Supabase: ${error.message}`)
}

export async function loadCloudMatchDecisions(): Promise<Record<string, MatchReviewDecision>> {
  const { data, error } = await client()
    .from('match_review_decisions')
    .select('platform_order_key,orderloop_order_key,outlets(name)')
  if (error) throw new Error(`Could not load matching decisions from Supabase: ${error.message}`)

  const decisions: Record<string, MatchReviewDecision> = {}
  for (const rawRow of data ?? []) {
    const row = rawRow as {
      platform_order_key: string
      orderloop_order_key: string | null
      outlets: { name: string } | { name: string }[] | null
    }
    const joinedOutlet = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets
    if (!joinedOutlet?.name || !row.platform_order_key) {
      console.error('Skipping malformed matching decision from Supabase.')
      continue
    }
    const decision: MatchReviewDecision = {
      outlet: joinedOutlet.name,
      platformOrderKey: row.platform_order_key,
      orderloopOrderKey: row.orderloop_order_key,
    }
    decisions[matchDecisionKey(decision.outlet, decision.platformOrderKey)] = decision
  }
  return decisions
}

export async function saveCloudMatchDecision(
  outletName: string,
  platformOrderKey: string,
  orderloopOrderKey: string | null,
  userId: string,
): Promise<void> {
  const outlet = (await outletLookup()).get(normalizeOutlet(outletName))
  if (!outlet) throw new Error(`Outlet "${outletName}" is not configured in Supabase.`)
  const { error } = await client().from('match_review_decisions').upsert({
    outlet_id: outlet.id,
    platform_order_key: platformOrderKey,
    orderloop_order_key: orderloopOrderKey,
    status: orderloopOrderKey ? 'matched' : 'unmatched',
    reviewed_by: userId,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'outlet_id,platform_order_key' })
  if (error) throw new Error(`Could not save the matching decision to Supabase: ${error.message}`)
}

export async function deleteCloudMatchDecision(outletName: string, platformOrderKey: string): Promise<void> {
  const outlet = (await outletLookup()).get(normalizeOutlet(outletName))
  if (!outlet) throw new Error(`Outlet "${outletName}" is not configured in Supabase.`)
  const { error } = await client().from('match_review_decisions')
    .delete()
    .eq('outlet_id', outlet.id)
    .eq('platform_order_key', platformOrderKey)
  if (error) throw new Error(`Could not clear the matching decision from Supabase: ${error.message}`)
}

export async function loadCloudCashInward(): Promise<CashInwardState> {
  const { data, error } = await client()
    .from('cash_inward')
    .select('cash_date,denoms,total_paise,outlet_id,outlets(name)')
  if (error) throw new Error(`Could not load cash inward from Supabase: ${error.message}`)

  const values: Record<string, number> = {}
  const denominations: Record<string, Record<string, number>> = {}
  for (const rawRow of data ?? []) {
    const row = rawRow as {
      cash_date: string
      denoms: unknown
      total_paise: number | string
      outlets: { name: string } | { name: string }[] | null
    }
    const joinedOutlet = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets
    if (!joinedOutlet?.name || !Number.isSafeInteger(Number(row.total_paise)) || Number(row.total_paise) < 0) {
      console.error('Skipping malformed cash inward data from Supabase.')
      continue
    }
    const key = `${row.cash_date}|${joinedOutlet.name}`
    values[key] = Number(row.total_paise)
    if (!row.denoms || typeof row.denoms !== 'object' || Array.isArray(row.denoms)) continue
    const counts: Record<string, number> = {}
    for (const [denomination, count] of Object.entries(row.denoms)) {
      if (!Number.isSafeInteger(count) || Number(count) < 0) {
        console.error('Skipping malformed denomination data from Supabase.')
        continue
      }
      counts[denomination] = Number(count)
    }
    denominations[key] = counts
  }
  return { values, denominations }
}

export async function saveCloudCashInward(
  date: string,
  outletNames: string[],
  state: CashInwardState,
): Promise<void> {
  const outlets = await outletLookup()
  const rows = outletNames.flatMap((name) => {
    const key = `${date}|${name}`
    const total = state.values[key]
    if (total === undefined) return []
    const outlet = outlets.get(normalizeOutlet(name))
    if (!outlet) throw new Error(`Outlet "${name}" is not configured in Supabase.`)
    return [{
      outlet_id: outlet.id,
      cash_date: date,
      denoms: state.denominations[key] ?? {},
      total_paise: total,
    }]
  })
  if (!rows.length) return
  const { error } = await client().from('cash_inward').upsert(rows, { onConflict: 'outlet_id,cash_date' })
  if (error) throw new Error(`Could not save cash inward to Supabase: ${error.message}`)
}

export async function loadCloudManualFoodCosts(): Promise<ManualFoodCost[]> {
  const { data, error } = await client()
    .from('food_cost_items')
    .select('id,item_name,variant,effective_date,cost_paise,outlets(name)')
    .eq('source', 'manual')
    .order('effective_date', { ascending: false })
  if (error) throw new Error(`Could not load manual food costs from Supabase: ${error.message}`)
  return (data ?? []).flatMap((rawRow) => {
    const row = rawRow as {
      id: string
      item_name: string
      variant: string | null
      effective_date: string
      cost_paise: number | string
      outlets: { name: string } | { name: string }[] | null
    }
    const joinedOutlet = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets
    const cost = Number(row.cost_paise)
    if (!joinedOutlet?.name || !Number.isSafeInteger(cost) || cost < 0) {
      console.error('Skipping malformed manual food cost from Supabase.')
      return []
    }
    return [{
      id: row.id,
      outlet: joinedOutlet.name,
      item: row.item_name,
      variant: row.variant ?? '',
      cost,
      effective: row.effective_date,
    }]
  })
}

export async function saveCloudManualFoodCost(row: ManualFoodCost): Promise<void> {
  const outlet = (await outletLookup()).get(normalizeOutlet(row.outlet))
  if (!outlet) throw new Error(`Outlet "${row.outlet}" is not configured in Supabase.`)
  const { error } = await client().from('food_cost_items').upsert({
    id: row.id,
    outlet_id: outlet.id,
    item_name: row.item,
    variant: row.variant || null,
    effective_date: row.effective,
    cost_paise: row.cost,
    source: 'manual',
  }, { onConflict: 'id' })
  if (error) throw new Error(`Could not save manual food cost to Supabase: ${error.message}`)
}

export async function deleteCloudManualFoodCost(id: string): Promise<void> {
  const { error } = await client().from('food_cost_items').delete().eq('id', id).eq('source', 'manual')
  if (error) throw new Error(`Could not remove manual food cost from Supabase: ${error.message}`)
}

export async function loadCloudDailyExpenses(): Promise<DailyExpense[]> {
  const { data, error } = await client()
    .from('daily_expenses')
    .select('id,expense_date,description,amount_paise,outlets(name)')
    .order('expense_date', { ascending: false })
  if (error) throw new Error(`Could not load daily expenses from Supabase: ${error.message}`)
  return (data ?? []).flatMap((rawRow) => {
    const row = rawRow as {
      id: string
      expense_date: string
      description: string
      amount_paise: number | string
      outlets: { name: string } | { name: string }[] | null
    }
    const joinedOutlet = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets
    const amountPaise = Number(row.amount_paise)
    if (!joinedOutlet?.name || !row.id || !row.expense_date || !row.description ||
      !Number.isSafeInteger(amountPaise) || amountPaise < 0) {
      console.error('Skipping malformed daily expense data from Supabase.')
      return []
    }
    return [{
      id: row.id,
      outlet: joinedOutlet.name,
      date: row.expense_date,
      description: row.description,
      amountPaise,
    }]
  })
}

export async function saveCloudDailyExpense(expense: DailyExpense): Promise<void> {
  const outlet = (await outletLookup()).get(normalizeOutlet(expense.outlet))
  if (!outlet) throw new Error(`Outlet "${expense.outlet}" is not configured in Supabase.`)
  const { error } = await client().from('daily_expenses').upsert({
    id: expense.id,
    outlet_id: outlet.id,
    expense_date: expense.date,
    description: expense.description,
    amount_paise: expense.amountPaise,
  }, { onConflict: 'outlet_id,expense_date,description' })
  if (error) throw new Error(`Could not save daily expense to Supabase: ${error.message}`)
}

export async function deleteCloudDailyExpense(id: string): Promise<void> {
  const { error } = await client().from('daily_expenses').delete().eq('id', id)
  if (error) throw new Error(`Could not remove daily expense from Supabase: ${error.message}`)
}

export async function loadCloudMonthlyExpenses(): Promise<MonthlyExpense[]> {
  const { data, error } = await client()
    .from('monthly_expenses')
    .select('id,month,category,amount_paise,outlets(name)')
    .order('month', { ascending: false })
  if (error) throw new Error(`Could not load monthly expenses from Supabase: ${error.message}`)
  return (data ?? []).flatMap((rawRow) => {
    const row = rawRow as {
      id: string
      month: string
      category: string
      amount_paise: number | string
      outlets: { name: string } | { name: string }[] | null
    }
    const joinedOutlet = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets
    const amountPaise = Number(row.amount_paise)
    if (!joinedOutlet?.name || !row.id || !row.month || !row.category ||
      !Number.isSafeInteger(amountPaise) || amountPaise < 0) {
      console.error('Skipping malformed monthly expense data from Supabase.')
      return []
    }
    return [{
      id: row.id,
      outlet: joinedOutlet.name,
      month: row.month,
      category: row.category,
      amountPaise,
    }]
  })
}

export async function saveCloudMonthlyExpense(expense: MonthlyExpense): Promise<void> {
  const outlet = (await outletLookup()).get(normalizeOutlet(expense.outlet))
  if (!outlet) throw new Error(`Outlet "${expense.outlet}" is not configured in Supabase.`)
  const { error } = await client().from('monthly_expenses').upsert({
    id: expense.id,
    outlet_id: outlet.id,
    month: expense.month,
    category: expense.category,
    amount_paise: expense.amountPaise,
  }, { onConflict: 'outlet_id,month,category' })
  if (error) throw new Error(`Could not save monthly expense to Supabase: ${error.message}`)
}

export async function deleteCloudMonthlyExpense(id: string): Promise<void> {
  const { error } = await client().from('monthly_expenses').delete().eq('id', id)
  if (error) throw new Error(`Could not remove monthly expense from Supabase: ${error.message}`)
}

export async function migrateLegacyBrowserData(userId: string): Promise<string> {
  const reportKey = 'flywithus.saved-imports.v1'
  const cashKey = 'flywithus.cash-inward.v1'
  const foodCostKey = 'flywithus.food-cost-manual.v1'
  const legacyReportsRaw = localStorage.getItem(reportKey)
  const legacyCashRaw = localStorage.getItem(cashKey)
  const legacyFoodCostsRaw = localStorage.getItem(foodCostKey)
  let migratedReports = 0
  let migratedCashEntries = 0
  let migratedFoodCosts = 0

  if (legacyReportsRaw) {
    const parsed: unknown = JSON.parse(legacyReportsRaw)
    if (!Array.isArray(parsed) || !parsed.every(validateReport)) {
      throw new Error('Legacy browser reports could not be validated. They were left untouched.')
    }
    const reports = normalizeSavedReports(parsed)
    if (reports.length) {
      await saveCloudReports(reports, userId)
      migratedReports = reports.length
    }
  }

  if (legacyCashRaw) {
    const parsed: unknown = JSON.parse(legacyCashRaw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Legacy browser cash inward could not be validated. It was left untouched.')
    }
    const stored = parsed as Record<string, unknown>
    const isCurrentFormat = 'values' in stored && 'denominations' in stored
    const rawValues = isCurrentFormat ? stored.values : stored
    if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
      throw new Error('Legacy browser cash inward values could not be validated. They were left untouched.')
    }
    const rawDenominations = isCurrentFormat ? stored.denominations : {}
    if (!rawDenominations || typeof rawDenominations !== 'object' || Array.isArray(rawDenominations)) {
      throw new Error('Legacy browser cash denominations could not be validated. They were left untouched.')
    }

    const grouped = new Map<string, CashInwardState>()
    for (const [key, total] of Object.entries(rawValues)) {
      const separator = key.indexOf('|')
      if (separator <= 0 || !Number.isSafeInteger(total) || Number(total) < 0) {
        throw new Error('Legacy browser cash inward contains an invalid date, outlet, or amount. It was left untouched.')
      }
      const date = key.slice(0, separator)
      const outlet = key.slice(separator + 1)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !outlet) {
        throw new Error('Legacy browser cash inward contains an invalid date or outlet. It was left untouched.')
      }
      const state = grouped.get(date) ?? { values: {}, denominations: {} }
      state.values[key] = Number(total)
      const counts = (rawDenominations as Record<string, unknown>)[key]
      if (counts !== undefined) {
        if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
          throw new Error('Legacy cash denomination data is invalid. It was left untouched.')
        }
        state.denominations[key] = counts as Record<string, number>
      }
      grouped.set(date, state)
    }
    for (const [date, state] of grouped) {
      const outletNames = Object.keys(state.values).map((key) => key.slice(key.indexOf('|') + 1))
      await saveCloudCashInward(date, outletNames, state)
      migratedCashEntries += outletNames.length
    }
  }

  if (legacyFoodCostsRaw) {
    const parsed: unknown = JSON.parse(legacyFoodCostsRaw)
    if (!Array.isArray(parsed)) {
      throw new Error('Legacy browser food costs could not be validated. They were left untouched.')
    }
    for (const rawRow of parsed) {
      if (!rawRow || typeof rawRow !== 'object') {
        throw new Error('A legacy food-cost row is invalid. The browser data was left untouched.')
      }
      const row = rawRow as Record<string, unknown>
      if (typeof row.id !== 'string' || typeof row.outlet !== 'string' ||
        typeof row.item !== 'string' || typeof row.variant !== 'string' ||
        typeof row.cost !== 'number' || !Number.isSafeInteger(row.cost) || row.cost < 0 ||
        typeof row.effective !== 'string' || !row.effective) {
        throw new Error('A legacy food-cost row is invalid or has no effective date. The browser data was left untouched.')
      }
      await saveCloudManualFoodCost(row as ManualFoodCost)
      migratedFoodCosts += 1
    }
  }

  localStorage.removeItem(reportKey)
  localStorage.removeItem(cashKey)
  localStorage.removeItem(foodCostKey)
  if (!migratedReports && !migratedCashEntries && !migratedFoodCosts) return ''
  return `Moved ${migratedReports} report(s), ${migratedCashEntries} cash inward record(s), and ${migratedFoodCosts} manual food-cost row(s) from this browser to Supabase.`
}
