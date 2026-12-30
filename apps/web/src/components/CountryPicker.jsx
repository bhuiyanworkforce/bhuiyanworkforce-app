import PropTypes from 'prop-types'
import SearchSelect from './SearchSelect'
import { countryOptions, listCountry } from '../lib/employerOptions'

// Drop-down of every country, A to Z, with a search bar.
export default function CountryPicker({ value, onChange, className, placeholder = 'Select country', label = 'Country', id }) {
  const current = listCountry(value)
  // An older saved value that is not in the list stays visible.
  const options = !current || countryOptions.some(o => o.value === current)
    ? countryOptions : [{ value: current, label: current }, ...countryOptions]
  return (
    <SearchSelect id={id} label={label} value={current} onChange={onChange} placeholder={placeholder}
      className={className} groups={[{ label: '', options }]} />
  )
}
CountryPicker.propTypes = {
  value: PropTypes.string, onChange: PropTypes.func.isRequired, className: PropTypes.string,
  placeholder: PropTypes.string, label: PropTypes.string, id: PropTypes.string,
}
