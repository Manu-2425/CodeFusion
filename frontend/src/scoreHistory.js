// Helpers for the score history page (R15).
// Snapshots come from GET /api/score-history, oldest first:
// [{ overall_score, risk_level, created_at }]. A snapshot is saved only
// when the score changes, so the score holds until the next snapshot.

export const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' }
]

// "Dec 1" for chart labels and the table.
export function formatDate(value) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/*
 * Chart points in SVG coordinates. Time runs left to right from the
 * start of the range to now; the score runs bottom (0) to top (100).
 */
export function chartPoints(snapshots, { width, height, days, now = new Date() }) {
  const end = now.getTime()
  const start = end - days * 24 * 60 * 60 * 1000
  const span = end - start

  return snapshots.map(snapshot => {
    const time = Math.min(Math.max(new Date(snapshot.created_at).getTime(), start), end)

    return {
      x: Math.round(((time - start) / span) * width * 10) / 10,
      y: Math.round((1 - snapshot.overall_score / 100) * height * 10) / 10,
      score: snapshot.overall_score,
      level: snapshot.risk_level,
      date: snapshot.created_at
    }
  })
}

/*
 * SVG path for a step line: the score stays flat until it changes, then
 * jumps, and the last score carries on to the right edge (today).
 */
export function stepPath(points, width) {
  if (points.length === 0) return ''

  let path = `M ${points[0].x} ${points[0].y}`

  for (let i = 1; i < points.length; i += 1) {
    path += ` H ${points[i].x} V ${points[i].y}`
  }

  return `${path} H ${width}`
}

// One sentence on how the score has moved over the range.
export function trendText(snapshots) {
  if (snapshots.length === 0) {
    return null
  }

  const first = snapshots[0]
  const last = snapshots[snapshots.length - 1]

  if (snapshots.length === 1) {
    return `Your score has been ${last.overall_score} (${last.risk_level}) since ${formatDate(first.created_at)}.`
  }

  const change = last.overall_score - first.overall_score
  const since = formatDate(first.created_at)

  if (change < 0) {
    return `Down ${-change} ${change === -1 ? 'point' : 'points'} since ${since}. Your devices are getting safer.`
  }

  if (change > 0) {
    return `Up ${change} ${change === 1 ? 'point' : 'points'} since ${since}. Check "What to fix first" to bring it down.`
  }

  return `Back to ${last.overall_score}, the same as on ${since}.`
}
