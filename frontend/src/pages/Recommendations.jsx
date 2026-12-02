import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getRecommendations } from '../api.js'
import RiskBadge from '../components/RiskBadge.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import {
  pointsSavedText,
  reasonLabel,
  recommendationPath,
  summaryText
} from '../recommendationText.js'

// One fix in the ranked list. The title links to the detail page (R16).
function RecommendationCard({ fix }) {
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
    </li>
  )
}

// Ranked list of fixes (R8): the one that saves the most points first.
function Recommendations() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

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
  }, [])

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
        {data.recommendations.length > 0 && (
          <ol className="recommendation-list">
            {data.recommendations.map(fix => (
              <RecommendationCard key={fix.id} fix={fix} />
            ))}
          </ol>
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
