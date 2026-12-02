import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  dismissRecommendation,
  getRecommendations,
  restoreRecommendation
} from '../api.js'
import RiskBadge from '../components/RiskBadge.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import {
  pointsSavedText,
  reasonLabel,
  recommendationPath,
  summaryText
} from '../recommendationText.js'

// One fix in the ranked list. The title links to the detail page (R16).
// Dismiss hides it from the list (R19); a dismissed fix can be restored.
function RecommendationCard({ fix, busy, onDismiss }) {
  return (
    <li className="card recommendation">
      <span className="recommendation-rank" aria-label={`Number ${fix.rank}`}>
        {fix.rank}
      </span>
      <div className="recommendation-body">
        <h2>
          <Link to={recommendationPath(fix.id)}>{fix.title}</Link>
        </h2>
        <p className="muted recommendation-meta">
          <span className="reason-tag">{reasonLabel(fix.reason)}</span> on {fix.deviceName}
        </p>
      </div>
      <span className="recommendation-points">{pointsSavedText(fix)}</span>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => onDismiss(fix)}
        aria-label={`Dismiss: ${fix.title}`}
      >
        Dismiss
      </button>
    </li>
  )
}

// Fixes the user dismissed, with a button to put each one back.
function DismissedList({ fixes, busy, onRestore }) {
  return (
    <section className="card dismissed-list">
      <h2>Dismissed ({fixes.length})</h2>
      <p className="muted">
        These fixes are hidden from your list, but they still count toward your risk score.
      </p>
      <ul>
        {fixes.map(fix => (
          <li key={fix.id}>
            <span>
              {fix.title} <span className="muted">· {pointsSavedText(fix)}</span>
            </span>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => onRestore(fix)}
              aria-label={`Restore: ${fix.title}`}
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Ranked list of fixes (R8): the one that saves the most points first.
function Recommendations() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    getRecommendations()
      .then(result => {
        if (active) setData(result)
      })
      .catch(err => {
        if (active) setError(err.message)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  // Dismiss or restore, then load the list again so the ranks and the
  // summary match what the backend now says.
  async function change(action, fix) {
    setBusy(true)
    setActionError(null)

    try {
      await action(fix.id)
      setReloadKey(key => key + 1)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  let content

  if (error) {
    content = (
      <StatusMessage title="Couldn't load your recommendations" tone="error">
        {error}
      </StatusMessage>
    )
  } else if (!data) {
    content = <StatusMessage title="Loading your recommendations…" />
  } else if (data.summary.riskScore === null) {
    content = (
      <StatusMessage title="No recommendations yet">
        {summaryText(data.summary)} <Link to="/devices/new">Add a device</Link>
      </StatusMessage>
    )
  } else {
    content = (
      <>
        <section className="card recommendations-summary">
          <RiskBadge score={data.summary.riskScore} level={data.summary.riskLevel} />
          <p>{summaryText(data.summary)}</p>
        </section>
        {actionError && <p className="field-error">{actionError}</p>}
        {data.recommendations.length > 0 && (
          <ol className="recommendation-list">
            {data.recommendations.map(fix => (
              <RecommendationCard
                key={fix.id}
                fix={fix}
                busy={busy}
                onDismiss={item => change(dismissRecommendation, item)}
              />
            ))}
          </ol>
        )}
        {data.dismissed.length > 0 && (
          <DismissedList
            fixes={data.dismissed}
            busy={busy}
            onRestore={item => change(restoreRecommendation, item)}
          />
        )}
      </>
    )
  }

  return (
    <>
      <h1>What to fix first</h1>
      <p className="muted page-intro">
        Fixes are ranked by how many points each one takes off your risk score.
        Click a fix to see why it matters and how to do it.
      </p>
      {content}
    </>
  )
}

export default Recommendations
