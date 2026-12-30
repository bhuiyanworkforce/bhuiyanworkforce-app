import { useState } from 'react'
import PropTypes from 'prop-types'

export default function LocationInput({ value, onChange }) {
  const [status, setStatus] = useState('')
  const locate = () => {
    if (!navigator.geolocation) { setStatus('Location is not available. Type it.'); return }
    setStatus('Finding…')
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      let place = `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=12&accept-language=en&lat=${coords.latitude}&lon=${coords.longitude}`)
        place = (await res.json()).display_name || place
      } catch { /* keep the coordinates */ }
      onChange(place.slice(0, 200))
      setStatus('')
    }, () => setStatus('Could not get location. Type it.'), { timeout: 10000 })
  }
  return (
    <div>
      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Current location
        <input value={value} onChange={e => onChange(e.target.value)} maxLength={200} placeholder="City, country"
          className="mt-1.5 w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 normal-case font-normal focus:outline-none focus:border-indigo-500" />
      </label>
      <button type="button" onClick={locate} className="text-xs text-indigo-400 font-semibold py-1">📍 Use my current location (this device) · OpenStreetMap</button>
      {status && <p role="status" className="text-xs text-amber-400">{status}</p>}
    </div>
  )
}

LocationInput.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired }
