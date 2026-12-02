import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getScoreHistory } from '../api.js'
import RiskBadge from '../components/RiskBadge.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import { riskClass } from '../risk.js'
import { RANGES, chartPoints, formatDate, stepPath, trendText } from '../scoreHistory.js'

const WIDTH = 600
const HEIGHT = 200
const BANDS = [25, 50, 75]

// Line chart of the overall score. Lines mark where Moderate (25),
// High (50) and Critical (75) start. The table below has the same data
// for screen readers, so the chart itself is hidden from them.
function HistoryChart({ snapshots, days }) {
  const points = chartPoints(snapshots, { width: WIDTH, height: HEIGHT, days })

  return (
    <svg
      className="history-chart"
      viewBox={`-8 -8 ${WIDTH + 16} ${HEIGHT + 16}`}
      aria-hidden="true"
    >
      {BANDS.map(band => (
        <line
          key={band}
          className="history-band"
          x1="0"
          x2={WIDTH}
          y1={HEIGHT - (band / 100) * HEIGHT}
          y2={HEIGHT - (band / 100) * HEIGHT}
        />
      ))}
      <path className="history-line" d={stepPath(points, WIDTH)} />
      {points.map(point => (
        <circle
          key={point.date}
          className={`history-point ${riskClass(point.level)}`}
          cx={point.x}
          cy={point.y}
          r="5"
        >
          <title>{`${formatDate(point.date)}: ${point.score} ${point.level}`}</title>
        </circle>
      ))}
    </svg>
  )
}

// How the overall risk score has changed over time (R15).
function ScoreHistory() {
  const [days, setDays] = useState(30)
  const [snapshots, setSnapshots] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    setSnapshots(null)
    setError(null)

    getScoreHistory(days)
      .then(result => {
        if (active) setSnapshots(result)
      })
      .catch(err => {
        if (active) setError(err.message)
      })

    return () => {
      active = false
    }
  }, [days])

  let content

  if (error) {
    content = (
      <StatusMessage title="Couldn't load your score history" tone="error">
        {error}
      </StatusMessage>
    )
  } else if (!snapshots) {
    content = <StatusMessage title="Loading your score history…" />
  } else if (snapshots.length === 0) {
    content = (
      <StatusMessage title="No score history yet">
        Your score is saved each time it changes, after you add, edit or remove a device or
        program. <Link to="/">Go to your dashboard</Link>
      </StatusMessage>
    )
  } else {
    content = (
      <>
        <section className="card">
          <p className="history-trend">{trendText(snapshots)}</p>
          <div className="history-chart-wrap">
            <div className="history-axis" aria-hidden="true">
              <span>100</span>
              <span>50</span>
              <span>0</span>
            </div>
            <HistoryChart snapshots={snapshots} days={days} />
          </div>
          <p className="score-scale">0 Low · 25 Moderate · 50 High · 75 Critical</p>
        </section>
        <section className="card history-table">
          <h2>Score changes</h2>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              {[...snapshots].reverse().map(snapshot => (
                <tr key={snapshot.snapshot_id ?? snapshot.created_at}>
                  <td>{formatDate(snapshot.created_at)}</td>
                  <td>
                    <RiskBadge score={snapshot.overall_score} level={snapshot.risk_level} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </>
    )
  }

  return (
    <>
      <div className="page-header">
        <h1>Score history</h1>
        <div className="choice-buttons" role="group" aria-label="Time range">
          {RANGES.map(range => (
            <button
              key={range.days}
              type="button"
              className={`choice-button${range.days === days ? ' selected' : ''}`}
              aria-pressed={range.days === days}
              onClick={() => setDays(range.days)}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted page-intro">Lower is safer. See whether your devices are getting safer over time.</p>
      {content}
    </>
  )
}

export default ScoreHistory
