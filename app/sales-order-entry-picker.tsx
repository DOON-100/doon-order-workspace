'use client'

import {ServiceSearchSelect} from './service-search-select'

type PickerProps = {
  value: string
  options: {value:string;label:string;keywords?:string}[]
  onChange: (value:string) => void
  placeholder?: string
  disabled?: boolean
  'aria-label': string
}

export function SalesEntryPicker({options,onChange,...props}:PickerProps) {
  return <ServiceSearchSelect {...props} onChange={event => onChange(event.target.value)}>
    {options.map(({value,label,keywords}) =>
      <option key={value} value={value}>{keywords && !label.includes(keywords) ? label + ' · ' + keywords : label}</option>
    )}
  </ServiceSearchSelect>
}
