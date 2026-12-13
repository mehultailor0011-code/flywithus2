import { channelFromRegister, type ImportedRow, type ParsedReport } from './imports'

export type MatchCandidate = {
  id: string
  paidPaise: number
  datetime: string
  orderId?: string
}
export function matchPlatformOrder(platform: MatchCandidate, orderloop: MatchCandidate[], tolerancePaise = 100) {
  if (platform.orderId) {
    const exactId = orderloop.find((order) => order.orderId === platform.orderId)
    if (exactId) return { status: 'matched' as const, matchId: exactId.id }
  }
  const candidates = orderloop.filter((order) =>
    order.paidPaise >= platform.paidPaise - tolerancePaise &&
    order.paidPaise <= platform.paidPaise + tolerancePaise &&
    order.datetime.slice(0, 10) === platform.datetime.slice(0, 10),
  )
  if (candidates.length === 1) return { status: 'matched' as const, matchId: candidates[0].id }
  if (candidates.length > 1) {
    const nearest = candidates.reduce((best, current) =>
      Math.abs(current.paidPaise - platform.paidPaise) < Math.abs(best.paidPaise - platform.paidPaise) ? current : best,
    )
    const nearestDistance = Math.abs(nearest.paidPaise - platform.paidPaise)
    if (candidates.filter((candidate) => Math.abs(candidate.paidPaise - platform.paidPaise) === nearestDistance).length === 1)
      return { status: 'review' as const, matchId: nearest.id }
  }
  return { status: 'review' as const, matchId: null }
}

export type MatchReviewDecision = {
  outlet: string
  platformOrderKey: string
  orderloopOrderKey: string | null
}

export type MatchReviewItem = {
  key: string
  decisionKey: string
  outlet: string
  platform: string
  date: string | null
  reference: string
  status: string
  amountPaise: number | null
  orderloopCandidates: Array<{ key: string; reference: string; amountPaise: number | null }>
  matchStatus: 'matched' | 'review' | 'unmatched' | 'excluded'
  suggestedOrderloopKey: string | null
  selectedOrderloopKey: string | null
  hasSavedDecision: boolean
}

type OrderloopReviewCandidate = {
  key: string
  outlet: string
  channel: ReturnType<typeof channelFromRegister>
  reference: string
  date: string | null
  amountPaise: number | null
}

function normalizedOutlet(outlet: string): string {
  return outlet.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function matchDecisionKey(outlet: string, platformOrderKey: string): string {
  return `${normalizedOutlet(outlet)}|${platformOrderKey}`
}

function reportRows(reports: ParsedReport[], type: ParsedReport['reportType']): Array<{
  report: ParsedReport
  row: ImportedRow
  index: number
}> {
  return reports.filter((report) => report.reportType === type)
    .flatMap((report) => report.rows.map((row, index) => ({ report, row, index })))
}

function platformOrderAmount(row: ImportedRow): number | null {
  return row.salesPaise ?? row.amountPaise
}

function reviewCandidateAmount(row: ImportedRow): number | null {
  return row.salesPaise ?? row.amountPaise
}

function orderloopChannel(row: ImportedRow): ReturnType<typeof channelFromRegister> {
  const platformField = row.fields.find((field) => {
    const separator = field.indexOf(':')
    return separator >= 0 && field.slice(0, separator).trim().toLowerCase() === 'platform'
  })
  const platformValue = platformField?.slice(platformField.indexOf(':') + 1).trim().toLowerCase() ?? ''
  if (platformValue.includes('zomato')) return 'zomato'
  if (platformValue.includes('swiggy')) return 'swiggy'
  if (platformValue.includes('toing')) return 'other'
  return channelFromRegister(row.channel)
}

export function buildMatchReviewItems(
  reports: ParsedReport[],
  decisions: Record<string, MatchReviewDecision>,
): MatchReviewItem[] {
  const orderloopRows = reportRows(reports, 'orderloop-register')
  const orderloopCandidates: OrderloopReviewCandidate[] = orderloopRows.map(({ report, row, index }) => ({
    key: `${report.hash}:${index}`,
    outlet: row.outlet || report.outlet,
    channel: orderloopChannel(row),
    reference: row.reference,
    date: row.date,
    amountPaise: reviewCandidateAmount(row),
  }))
  const platformRows = [
    ...reportRows(reports, 'zomato-settlement').map((item) => ({ ...item, platform: 'Zomato' })),
    ...reportRows(reports, 'swiggy-settlement').map((item) => ({
      ...item,
      platform: item.row.channel.toLowerCase().includes('toing') ? 'Toing' : 'Swiggy',
    })),
  ]
  const scopedCandidates = platformRows.map(({ report, row, platform }) => {
    const outlet = row.outlet || report.outlet
    const orderloopChannel = platform === 'Zomato'
      ? 'zomato'
      : platform === 'Swiggy'
        ? 'swiggy'
        : 'other'
    return orderloopCandidates.filter((candidate) =>
      normalizedOutlet(candidate.outlet) === normalizedOutlet(outlet) &&
      candidate.channel === orderloopChannel &&
      (!row.date || !candidate.date || candidate.date === row.date),
    )
  })
  const validSavedKeys = platformRows.flatMap(({ report, row, index }, platformIndex) => {
    const outlet = row.outlet || report.outlet
    const decision = decisions[matchDecisionKey(outlet, `${report.hash}:${index}`)]
    const validCandidates = scopedCandidates[platformIndex]
    return decision?.orderloopOrderKey && validCandidates.some((candidate) => candidate.key === decision.orderloopOrderKey)
      ? [decision.orderloopOrderKey]
      : []
  })
  const savedAssignmentCounts = new Map<string, number>()
  for (const key of validSavedKeys) savedAssignmentCounts.set(key, (savedAssignmentCounts.get(key) ?? 0) + 1)
  const assignedOrderloopKeys = new Set(validSavedKeys)

  const items = platformRows.map(({ report, row, index, platform }, platformIndex): MatchReviewItem => {
    const key = `${report.hash}:${index}`
    const outlet = row.outlet || report.outlet
    const decisionKey = matchDecisionKey(outlet, key)
    const candidates = scopedCandidates[platformIndex]
    const savedDecision = decisions[decisionKey]
    const isExcluded = /cancel|reject|fail|refund|undeliver/i.test(row.status)
    const amountPaise = platformOrderAmount(row)
    let matchStatus: MatchReviewItem['matchStatus'] = 'unmatched'
    let suggestedOrderloopKey: string | null = null
    let selectedOrderloopKey: string | null = null

    if (isExcluded) {
      matchStatus = 'excluded'
    } else if (savedDecision) {
      selectedOrderloopKey = savedDecision.orderloopOrderKey
      if (!savedDecision.orderloopOrderKey) {
        matchStatus = 'unmatched'
      } else if (savedAssignmentCounts.get(savedDecision.orderloopOrderKey) === 1 &&
        candidates.some((candidate) => candidate.key === savedDecision.orderloopOrderKey)) {
        matchStatus = 'matched'
      } else {
        selectedOrderloopKey = null
        matchStatus = 'review'
      }
    } else if (row.date && amountPaise !== null) {
      const usableCandidates = candidates.filter((candidate): candidate is typeof candidate & {
        date: string
        amountPaise: number
      } => Boolean(candidate.date) && candidate.amountPaise !== null)
      const result = matchPlatformOrder(
        {
          id: key,
          paidPaise: amountPaise,
          datetime: row.date,
          orderId: row.reference,
        },
        usableCandidates
          .map((candidate) => ({
            id: candidate.key,
            paidPaise: candidate.amountPaise,
            datetime: candidate.date,
            orderId: candidate.reference,
          })),
      )
      suggestedOrderloopKey = result.matchId
      if (result.status === 'matched' && result.matchId && !assignedOrderloopKeys.has(result.matchId)) {
        selectedOrderloopKey = result.matchId
        matchStatus = 'matched'
      } else {
        matchStatus = 'review'
      }
    } else {
      matchStatus = 'review'
    }

    if (selectedOrderloopKey) assignedOrderloopKeys.add(selectedOrderloopKey)
    return {
      key,
      decisionKey,
      outlet,
      platform,
      date: row.date,
      reference: row.reference,
      status: row.status,
      amountPaise,
      orderloopCandidates: candidates.map((candidate) => ({
        key: candidate.key,
        reference: candidate.reference,
        amountPaise: candidate.amountPaise,
      })),
      matchStatus,
      suggestedOrderloopKey,
      selectedOrderloopKey,
      hasSavedDecision: Boolean(savedDecision),
    }
  })

  return items
}
