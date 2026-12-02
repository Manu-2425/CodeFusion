import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  dismissRecommendation,
  getRecommendations,
  restoreRecommendation
} from '../api.js'
import RiskBadge from '../components/RiskBadge.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import { pointsSavedText, reasonLabel } from '../recommendationText.js'

// One recommendation (R16): why it was suggested and the steps to fix it.
// The fix is looked up by its id in GET /api/recommendations, so the page
// always shows the current text and points saved.
function RecommendationDetail() {
  const { fixId } = useParams()
  const navigate = useNavigate()
  const [fix, setFix] = useState(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    setFix(null)
    setMissing(false)
    setError(null)

    getRecommendations()
      .then(data => {
        if (!active) return
        const found = [...data.recommendations, ...data.dismissed].find(item => item.id === fixId)
        if (found) {
          setFix(found)
        } else {
          setMissing(true)
        }
      })
      .catch(err => {
        if (active) setError(err.message)
      })

    return () => {
      active = false
    }
  }, [fixId])

  // Dismissing goes back to the list; restoring stays on this page.
  async function toggleDismissed() {
    setBusy(true)
    setActionError(null)

    try {
      if (fix.dismissed) {
        await restoreRecommendation(fix.id)
        setFix({ ...fix, dismissed: false })
      } else {
        await dismissRecommendation(fix.id)
        navigate('/recommendations', { state: { notice: `Dismissed: ${fix.title}` } })
      }
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  let content

  if (error) {
    content = (
      <StatusMessage title="Couldn't load this recommendation" tone="error">
        {error}
      </StatusMessage>
    )
  } else if (missing) {
    content = (
      <StatusMessage title="This recommendation isn't on your list any more">
        It may already be fixed, or the device or program was removed.
      </StatusMessage>
    )
  } else if (!fix) {
    content = <StatusMessage title="Loading…" />
  } else {
    content = (
      <>
        <div className="page-header">
          <h1>{fix.title}</h1>
          <div className="page-actions">
            <button type="button" className="button" disabled={busy} onClick={toggleDismissed}>
              {fix.dismissed ? 'Restore to my list' : 'Dismiss'}
            </button>
          </div>
        </div>
        {actionError && <p className="field-error">{actionError}</p>}
        <p className="recommendation-meta">
          <span className="reason-tag">{reasonLabel(fix.reason)}</span>{' '}
          <RiskBadge score={fix.riskScore} level={fix.riskLevel} />{' '}
          <span className="recommendation-points">{pointsSavedText(fix)}</span>
          {fix.dismissed && <span className="muted"> · Dismissed</span>}
        </p>
        <div className="recommendation-detail">
          <section className="card">
            <h2>Why we suggest this</h2>
            <p>{fix.why}</p>
            <p className="muted">
              {fix.itemName} on {fix.deviceName}.{' '}
              <Link to={`/devices/${fix.deviceId}`}>See this device</Link>
            </p>
          </section>
          <section className="card">
            <h2>How to fix it</h2>
            <ol className="recommendation-steps">
              {fix.steps.map(step => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        </div>
      </>
    )
  }

  return (
    <>
      <p className="breadcrumb">
        <Link to="/recommendations">What to fix first</Link> /
      </p>
      {content}
    </>
  )
}

export default RecommendationDetail
