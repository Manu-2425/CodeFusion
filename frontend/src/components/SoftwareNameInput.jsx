import { useEffect, useRef, useState } from 'react'
import { searchProducts } from '../api.js'
import { moveHighlight, searchText } from '../productSuggestions.js'

const SEARCH_DELAY_MS = 200

/*
 * Software name field with suggestions from the programs Cyber Buddy can
 * check (R2, DR2). Typing anything else is still allowed (fallback).
 *
 * onChange(text)    every change to the text
 * onPick(product)   a suggestion was chosen ({ id, name, vendor })
 * onMatch(match, n) the listed program the current text will be checked
 *                   as (null when none, undefined when the search failed)
 *                   and n, the number of suggestions
 */
function SoftwareNameInput({ id, value, onChange, onPick, onMatch, invalid, describedBy }) {
  const [suggestions, setSuggestions] = useState([])
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const latestSearch = useRef(0)
  const onMatchRef = useRef(onMatch)
  const listId = `${id}-suggestions`

  useEffect(() => {
    onMatchRef.current = onMatch
  }, [onMatch])

  // Search shortly after typing stops; ignore answers to older searches.
  useEffect(() => {
    const text = searchText(value)
    if (text === null) {
      setSuggestions([])
      onMatchRef.current?.(null, 0)
      return
    }

    const searchId = ++latestSearch.current
    const timer = setTimeout(() => {
      searchProducts(text)
        .then(({ products, match }) => {
          if (searchId !== latestSearch.current) return
          setSuggestions(products)
          setHighlight(-1)
          onMatchRef.current?.(match, products.length)
        })
        .catch(() => {
          // Suggestions are a help, not a requirement: the field keeps working.
          if (searchId !== latestSearch.current) return
          setSuggestions([])
          onMatchRef.current?.(undefined, 0)
        })
    }, SEARCH_DELAY_MS)

    return () => clearTimeout(timer)
  }, [value])

  function pick(product) {
    onChange(product.name)
    onPick?.(product)
    setOpen(false)
    setHighlight(-1)
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setHighlight(current =>
        moveHighlight(current, event.key === 'ArrowDown' ? 1 : -1, suggestions.length)
      )
    } else if (event.key === 'Enter' && open && highlight >= 0) {
      // Choose the suggestion instead of submitting the form.
      event.preventDefault()
      pick(suggestions[highlight])
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
      setHighlight(-1)
    }
  }

  const showList = open && suggestions.length > 0

  return (
    <div className="autocomplete">
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && highlight >= 0 ? `${listId}-${highlight}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        maxLength={150}
        value={value}
        placeholder="Start typing, e.g. Chrome"
        onChange={event => {
          onChange(event.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />

      {showList && (
        <ul className="autocomplete-list" id={listId} role="listbox" aria-label="Programs we can check">
          {suggestions.map((product, index) => (
            <li
              key={product.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === highlight}
              className="autocomplete-option"
              // mousedown, not click: it runs before the input loses focus.
              onMouseDown={event => {
                event.preventDefault()
                pick(product)
              }}
              onMouseEnter={() => setHighlight(index)}
            >
              <span>{product.name}</span>
              <span className="autocomplete-vendor">{product.vendor}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default SoftwareNameInput
