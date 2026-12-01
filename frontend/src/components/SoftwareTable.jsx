import { Link } from 'react-router-dom'
import RiskBadge from './RiskBadge.jsx'
import SourceBadge from './SourceBadge.jsx'
import { NVD_DETAIL_URL, vulnerabilityText } from '../vulnerabilityText.js'

// Up to three CVE ids, linked to their NVD pages for the details.
function CveLinks({ cves = [] }) {
  if (cves.length === 0) return null
  return (
    <span className="cve-links">
      {cves.slice(0, 3).map(cve => (
        <a key={cve.id} href={`${NVD_DETAIL_URL}${cve.id}`} target="_blank" rel="noreferrer">
          {cve.id}
        </a>
      ))}
    </span>
  )
}

function SoftwareTable({ deviceId, software, onRemove }) {
  if (software.length === 0) {
    return <p className="muted">No programs added for this device yet.</p>
  }

  return (
    <table className="table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Version</th>
          <th>Status</th>
          <th>Risk</th>
          <th>
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {software.map(item => (
          <tr key={item.id}>
            <td>
              {item.name}
              <SourceBadge source={item.source} short />
            </td>
            <td>{item.version}</td>
            <td>
              {(() => {
                const status = vulnerabilityText(item)
                return (
                  <>
                    <span className={`vuln-status vuln-status-${status.tone}`}>{status.text}</span>
                    <CveLinks cves={item.vulnerabilities?.cves} />
                  </>
                )
              })()}
            </td>
            <td>
              <RiskBadge score={item.riskScore} level={item.riskLevel} />
            </td>
            <td className="row-actions">
              <Link to={`/devices/${deviceId}/software/${item.id}/edit`}>Edit</Link>
              <button
                type="button"
                className="link-button"
                onClick={() => onRemove(item)}
              >
                Remove
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default SoftwareTable
