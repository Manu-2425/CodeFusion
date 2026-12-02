import test from 'node:test'
import assert from 'node:assert/strict'
import { chartPoints, stepPath, trendText, formatDate, RANGES } from '../src/scoreHistory.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

function snapshot(daysAgo, score, level = 'Low') {
  return {
    overall_score: score,
    risk_level: level,
    created_at: new Date(NOW.getTime() - daysAgo * DAY).toISOString()
  }
}

test('The ranges match the ones the backend accepts', () => {
  assert.deepEqual(RANGES.map(range => range.days), [30, 90, 365])
})

test('Points run from the start of the range to today, score 100 at the top', () => {
  const points = chartPoints(
    [snapshot(30, 100), snapshot(15, 50), snapshot(0, 0)],
    { width: 300, height: 100, days: 30, now: NOW }
  )

  assert.deepEqual(points.map(point => [point.x, point.y]), [[0, 0], [150, 50], [300, 100]])
  assert.equal(points[1].score, 50)
})

test('Snapshots outside the range are kept on the edge of the chart', () => {
  const [point] = chartPoints([snapshot(40, 60)], { width: 300, height: 100, days: 30, now: NOW })
  assert.equal(point.x, 0)
})

test('The line holds each score until it changes, then runs to today', () => {
  const points = [{ x: 0, y: 40 }, { x: 100, y: 70 }]
  assert.equal(stepPath(points, 300), 'M 0 40 H 100 V 70 H 300')
  assert.equal(stepPath([], 300), '')
})

test('The trend says whether the score went down, up or back', () => {
  assert.match(trendText([snapshot(10, 64, 'High'), snapshot(1, 26)]), /^Down 38 points since /)
  assert.match(trendText([snapshot(10, 20), snapshot(1, 21)]), /^Up 1 point since /)
  assert.match(trendText([snapshot(10, 30), snapshot(5, 50), snapshot(1, 30)]), /^Back to 30/)
})

test('One snapshot gives the score so far, and none gives no trend', () => {
  assert.match(trendText([snapshot(3, 15)]), /^Your score has been 15 \(Low\) since /)
  assert.equal(trendText([]), null)
})

test('Dates are short and readable', () => {
  assert.equal(formatDate('2026-12-01T12:00:00Z'), 'Dec 1')
})
