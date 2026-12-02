// Plain-language text for the recommendations page (R8, R16).
// Fixes and the summary come from GET /api/recommendations.

// "Saves 14 points" for the overall score. A fix can lower its device's
// score without changing the overall score, because the overall score
// weighs the riskiest device most.
export function pointsSavedText(fix = {}) {
  const points = fix.pointsSaved ?? 0

  if (points > 0) {
    return `Saves ${points} ${points === 1 ? 'point' : 'points'}`
  }

  const devicePoints = fix.devicePointsSaved ?? 0

  if (devicePoints > 0) {
    return `Lowers ${fix.deviceName || 'this device'} by ${devicePoints} ${devicePoints === 1 ? 'point' : 'points'}`
  }

  return 'Lowers your risk'
}

// One line under the score: what doing every fix would change.
export function summaryText(summary = {}) {
  const {
    count = 0,
    riskScore = null,
    scoreIfAllFixed = null,
    levelIfAllFixed,
    dismissedCount = 0
  } = summary

  if (riskScore === null) {
    return 'Add a device to get recommendations.'
  }

  if (count === 0 && dismissedCount > 0) {
    return "You've dismissed every fix. Restore one below to see it in your list again."
  }

  if (count === 0) {
    return 'Nothing to fix right now. Check back after you add or update devices and programs.'
  }

  const fixes = count === 1 ? 'this fix' : `all ${count} fixes`
  return `Do ${fixes} to bring your score from ${riskScore} to ${scoreIfAllFixed} (${levelIfAllFixed}).`
}

// Short label for what kind of fix it is.
export function reasonLabel(reason) {
  switch (reason) {
    case 'end_of_life':
      return 'No longer supported'
    case 'outdated':
      return 'Update available'
    case 'vulnerable':
      return 'Known security problems'
    default:
      return 'Fix'
  }
}

// Link to a fix's detail page; ids look like "os:<uuid>".
export function recommendationPath(id) {
  return `/recommendations/${encodeURIComponent(id)}`
}
