import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { createSoftware, getSoftware, updateSoftware } from '../api.js'
import FormField from '../components/FormField.jsx'
import SoftwareNameInput from '../components/SoftwareNameInput.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import { matchHint } from '../productSuggestions.js'
import { validateSoftware } from '../validation.js'

const EMPTY_SOFTWARE = { name: '', version: '', vendor: '' }

// Used for both adding (/devices/:deviceId/software/new) and editing
// (/devices/:deviceId/software/:softwareId/edit).
function SoftwareForm() {
  const { deviceId, softwareId } = useParams()
  const isEdit = Boolean(softwareId)
  const navigate = useNavigate()
  const [values, setValues] = useState(EMPTY_SOFTWARE)
  const [loading, setLoading] = useState(isEdit)
  const [loadError, setLoadError] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)
  // Listed program the name will be checked as (null: none, undefined: unknown).
  const [match, setMatch] = useState(undefined)
  const [suggestionCount, setSuggestionCount] = useState(0)
  // The program last chosen from the list and the vendor it filled in.
  const picked = useRef(null)

  const devicePath = `/devices/${deviceId}`

  useEffect(() => {
    if (!isEdit) return

    let active = true

    getSoftware(deviceId)
      .then(software => {
        if (!active) return

        const item = software.find(entry => entry.software_id === softwareId)

        if (!item) {
          setLoadError('This program may have been removed.')
        } else {
          setValues({
            name: item.name,
            version: item.version,
            vendor: item.vendor ?? ''
          })
        }

        setLoading(false)
      })
      .catch(err => {
        if (!active) return
        setLoadError(err.message)
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [deviceId, softwareId, isEdit])

  function setField(field, value) {
    setValues(current => ({ ...current, [field]: value }))
  }

  // Choosing a listed program also fills in its vendor.
  function handlePick(product) {
    picked.current = { name: product.name, vendor: product.vendor }
    setValues(current => ({ ...current, name: product.name, vendor: product.vendor }))
  }

  // When the name changes away from a chosen program, the vendor it filled
  // in no longer fits, so it is cleared. A vendor the user typed is kept.
  function handleNameChange(text) {
    const choice = picked.current
    if (choice && text !== choice.name) {
      picked.current = null
      setValues(current => ({
        ...current,
        name: text,
        vendor: current.vendor === choice.vendor ? '' : current.vendor
      }))
      return
    }
    setField('name', text)
  }

  function handleVendorChange(text) {
    // The user is now choosing the vendor themselves.
    picked.current = null
    setField('vendor', text)
  }

  function handleMatch(found, count) {
    setMatch(found)
    setSuggestionCount(count)
  }

  async function handleSubmit(event) {
    event.preventDefault()

    const found = validateSoftware(values)
    setErrors(found)

    if (Object.keys(found).length > 0) {
      return
    }

    setSaving(true)
    setServerError(null)

    try {
      const fields = {
        name: values.name.trim(),
        version: values.version.trim(),
        vendor: values.vendor.trim() || undefined
      }

      if (isEdit) {
        await updateSoftware(softwareId, fields)
      } else {
        await createSoftware(deviceId, fields)
      }

      navigate(devicePath, {
        state: { notice: isEdit ? 'Software updated.' : 'Software added.' }
      })
    } catch (err) {
      setServerError(err.message)
      setSaving(false)
    }
  }

  const hint = match === undefined ? null : matchHint(values.name, match, suggestionCount)
  const nameDescribedBy = [
    hint ? 'software-name-match' : null,
    errors.name ? 'software-name-error' : null
  ].filter(Boolean).join(' ') || undefined

  if (loading) {
    return <StatusMessage title="Loading software…" />
  }

  if (loadError) {
    return (
      <StatusMessage title="Couldn't load this program" tone="error">
        {loadError}
      </StatusMessage>
    )
  }

  return (
    <>
      <p className="breadcrumb">
        <Link to="/">Dashboard</Link> › <Link to={devicePath}>Device</Link> ›{' '}
        {isEdit ? 'Edit software' : 'Add software'}
      </p>
      <h1>{isEdit ? 'Edit software' : 'Add software'}</h1>
      <p className="muted">
        {isEdit
          ? 'Correct the name or version of this program.'
          : 'Add a program installed on this device.'}
      </p>

      <form className="card form-card" onSubmit={handleSubmit} noValidate>
        <FormField id="software-name" error={errors.name} label="Software name">
          <SoftwareNameInput
            id="software-name"
            invalid={Boolean(errors.name)}
            describedBy={nameDescribedBy}
            value={values.name}
            onChange={handleNameChange}
            onPick={handlePick}
            onMatch={handleMatch}
          />
          <p
            id="software-name-match"
            className={`match-hint${hint ? ` match-hint-${hint.tone}` : ''}`}
            aria-live="polite"
          >
            {hint?.text}
          </p>
        </FormField>

        <FormField
          id="software-version"
          error={errors.version}
          label="Version"
          hint="Tip: in most apps, open Help → About to see the version."
        >
          <input
            id="software-version"
            aria-invalid={Boolean(errors.version)}
            aria-describedby={errors.version ? 'software-version-error' : undefined}
            maxLength={100}
            value={values.version}
            onChange={event => setField('version', event.target.value)}
            placeholder="e.g. 118.0"
          />
        </FormField>

        <FormField id="software-vendor" error={errors.vendor} label="Vendor (optional)">
          <input
            id="software-vendor"
            aria-invalid={Boolean(errors.vendor)}
            aria-describedby={errors.vendor ? 'software-vendor-error' : undefined}
            maxLength={150}
            value={values.vendor}
            onChange={event => handleVendorChange(event.target.value)}
            placeholder="e.g. Google"
          />
        </FormField>

        <p className="form-note">
          Programs on our list are checked for known vulnerabilities as soon as
          you save. Other programs are saved too, and show as
          &ldquo;Can&apos;t check&rdquo;.
        </p>

        {serverError && <p className="field-error">{serverError}</p>}

        <div className="form-actions">
          <Link to={devicePath} className="button">Cancel</Link>
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add software'}
          </button>
        </div>
      </form>
    </>
  )
}

export default SoftwareForm
