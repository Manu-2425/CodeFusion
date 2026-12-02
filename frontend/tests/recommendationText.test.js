import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pointsSavedText,
  summaryText,
  reasonLabel,
  recommendationPath
} from '../src/recommendationText.js'

test('Points saved are counted with the right word', () => {
  assert.equal(pointsSavedText({ pointsSaved: 14 }), 'Saves 14 points')
  assert.equal(pointsSavedText({ pointsSaved: 1 }), 'Saves 1 point')
})

test('A fix that only lowers its device says so', () => {
  assert.equal(
    pointsSavedText({ pointsSaved: 0, devicePointsSaved: 3, deviceName: 'Sample Mac' }),
    'Lowers Sample Mac by 3 points'
  )
  assert.equal(pointsSavedText({ pointsSaved: 0, devicePointsSaved: 0 }), 'Lowers your risk')
  assert.equal(pointsSavedText(), 'Lowers your risk')
})

test('The summary says what doing every fix would change', () => {
  assert.equal(
    summaryText({ count: 3, riskScore: 86, scoreIfAllFixed: 0, levelIfAllFixed: 'Low' }),
    'Do all 3 fixes to bring your score from 86 to 0 (Low).'
  )
  assert.equal(
    summaryText({ count: 1, riskScore: 40, scoreIfAllFixed: 12, levelIfAllFixed: 'Low' }),
    'Do this fix to bring your score from 40 to 12 (Low).'
  )
})

test('The summary covers an empty inventory and nothing to fix', () => {
  assert.equal(summaryText({ count: 0, riskScore: null }), 'Add a device to get recommendations.')
  assert.equal(summaryText(), 'Add a device to get recommendations.')
  assert.match(summaryText({ count: 0, riskScore: 0 }), /^Nothing to fix right now/)
})

test('The summary says when every fix was dismissed', () => {
  assert.match(
    summaryText({ count: 0, riskScore: 64, dismissedCount: 2 }),
    /^You've dismissed every fix/
  )
})

test('Each reason has a short label', () => {
  assert.equal(reasonLabel('end_of_life'), 'No longer supported')
  assert.equal(reasonLabel('outdated'), 'Update available')
  assert.equal(reasonLabel('vulnerable'), 'Known security problems')
  assert.equal(reasonLabel('something_new'), 'Fix')
})

test('Detail links encode the id', () => {
  assert.equal(
    recommendationPath('os:11111111-1111-4111-8111-111111111111'),
    '/recommendations/os%3A11111111-1111-4111-8111-111111111111'
  )
})
