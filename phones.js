import { parsePhoneNumber } from './phone-metadata.js'

// No default region: a national prefix is never a country calling code.
export function phoneDetails(value) {
  const raw = value.trim()
  const compact = raw.replace(/[\s()./\-\u2010-\u2015\u2212]/g, '')
  const clean = /^\+?\d+$/.test(compact) ? compact : raw
  const fallback = {
    display: raw,
    stored: raw,
    clean,
    review: compact.startsWith('8'),
  }
  if (!/^\+\d{4,17}$/.test(compact)) return fallback
  const phone = parsePhoneNumber(compact, { extract: false })
  if (!phone?.isValid()) return fallback

  const [country, group, ...rest] = phone.formatInternational().split(' ')
  const separator = country === '+7' || country === '+1' ? '-' : ' '
  const display = rest.length
    ? `${country} (${group}) ${rest.join(separator)}`
    : `${country} ${group}`
  return { display, stored: phone.number, clean: phone.number, review: false }
}
