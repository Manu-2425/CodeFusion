// Helpers for the software name autocomplete (R2, DR2).
// Kept free of React so they can be tested with node --test.

// Longest name the backend accepts for a product search.
export const MAX_QUERY_LENGTH = 100

// Text to send to /api/products, or null when it can't be searched.
export function searchText(value) {
  const text = String(value ?? '').trim()
  return text.length > MAX_QUERY_LENGTH ? null : text
}

/*
 * Next highlighted suggestion for the arrow keys. -1 means none;
 * moving past either end wraps around, like most search boxes.
 */
export function moveHighlight(current, step, count) {
  if (count <= 0) return -1
  if (current < 0) return step > 0 ? 0 : count - 1
  return (current + step + count) % count
}

/*
 * What the form says under the name field, or null before anything is
 * typed. match is the listed program the name will be checked as;
 * suggestionCount is how many listed programs still fit what was typed.
 */
export function matchHint(name, match, suggestionCount = 0) {
  if (!String(name ?? '').trim()) return null

  if (match) {
    return {
      tone: 'good',
      text: `On our list as ${match.name}: it will be checked for known vulnerabilities.`
    }
  }

  if (suggestionCount > 0) {
    return {
      tone: 'muted',
      text: 'Choose a program from the list so it can be checked, or keep typing.'
    }
  }

  return {
    tone: 'muted',
    text: "Not on our list: you can still add it, but it will show as “Can't check”."
  }
}
