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
