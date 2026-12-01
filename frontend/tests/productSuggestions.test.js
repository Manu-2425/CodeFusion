import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_QUERY_LENGTH, matchHint, moveHighlight, searchText } from '../src/productSuggestions.js'

test('Search text is trimmed and too-long text is not searched', () => {
  assert.equal(searchText('  chrome '), 'chrome')
  assert.equal(searchText(''), '')
  assert.equal(searchText(undefined), '')
  assert.equal(searchText('a'.repeat(MAX_QUERY_LENGTH)), 'a'.repeat(MAX_QUERY_LENGTH))
  assert.equal(searchText('a'.repeat(MAX_QUERY_LENGTH + 1)), null)
})

test('Arrow keys move through suggestions and wrap around', () => {
  assert.equal(moveHighlight(-1, 1, 3), 0, 'down from nothing picks the first')
  assert.equal(moveHighlight(-1, -1, 3), 2, 'up from nothing picks the last')
  assert.equal(moveHighlight(0, 1, 3), 1)
  assert.equal(moveHighlight(2, 1, 3), 0, 'down from the last wraps to the first')
  assert.equal(moveHighlight(0, -1, 3), 2, 'up from the first wraps to the last')
  assert.equal(moveHighlight(1, 1, 0), -1, 'no suggestions, nothing highlighted')
})

test('A listed program says it will be checked', () => {
  const hint = matchHint('vs code', { id: 'vscode', name: 'Visual Studio Code' })
  assert.equal(hint.tone, 'good')
  assert.equal(hint.text, 'On our list as Visual Studio Code: it will be checked for known vulnerabilities.')
})

test("Other programs can still be added but can't be checked", () => {
  const hint = matchHint('My Own Tool', null)
  assert.equal(hint.tone, 'muted')
  assert.match(hint.text, /Not on our list/)
  assert.match(hint.text, /Can't check/)
})

test('While typing, the user is pointed to the suggestions', () => {
  const hint = matchHint('chr', null, 1)
  assert.equal(hint.tone, 'muted')
  assert.equal(hint.text, 'Choose a program from the list so it can be checked, or keep typing.')
})

test('Nothing is said before a name is typed', () => {
  assert.equal(matchHint('', null), null)
  assert.equal(matchHint('   ', { name: 'Google Chrome' }), null)
})
