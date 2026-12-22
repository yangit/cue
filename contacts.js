import { uid } from './vault.js'
import { phoneDetails } from './phones.js'

// Compare local calendar dates, including across daylight-saving changes.
export function birthdays(contacts, now = new Date()) {
  const y = now.getFullYear(),
    m = now.getMonth(),
    d = now.getDate()
  const today = new Date(y, m, d)
  const tomorrow = new Date(y, m, d + 1)
  const clamped = (year, month, day) =>
    new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()))
  const limit = clamped(y, m + 1, d)
  const result = new Map()
  for (const c of contacts) {
    if (c.deleted || !c.birthday) continue
    const parts = c.birthday.trim().match(/^(?:(\d{4})-?|--)?(\d{2})-?(\d{2})$/)
    if (!parts) continue
    const month = Number(parts[2]) - 1,
      day = Number(parts[3])
    const birthYear = Number(parts[1])
    const original = new Date(birthYear || 2000, month, day)
    if (original.getMonth() !== month || original.getDate() !== day) continue
    let date = clamped(y, month, day)
    if (date < today) date = clamped(y + 1, month, day)
    const label =
      +date === +today
        ? 'Today'
        : +date === +tomorrow
          ? 'Tomorrow'
          : date.toLocaleDateString('en', { month: 'short', day: 'numeric' })
    const age =
      birthYear > 0 && birthYear <= date.getFullYear()
        ? date.getFullYear() - birthYear
        : null
    result.set(c.id, { date, label, age, upcoming: date <= limit })
  }
  return result
}

export const lists = { phones: 'Phone', emails: 'Email', addresses: 'Address' }
export const fields = {
  name: 'Full name',
  aliases: 'Aliases',
  org: 'Company',
  title: 'Job title',
  telegram: 'Telegram',
  birthday: 'Birthday',
  groups: 'Groups',
  notes: 'Notes',
}
export function telegramUsername(value) {
  const text = value?.trim() || ''
  if (!text) return ''
  const match = text.match(/^@?([a-z0-9_]{1,32})$/i)
  if (!match) throw Error('Enter a Telegram username such as @alex_morgan.')
  return match[1]
}
export const split = (s) =>
  (s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
export const groupKey = (name) => name.trim().normalize().toLowerCase()
export function normalizeContact(c) {
  const groups = [...new Set(split(c.groups).map(groupKey))].join(', ')
  const changed = groups !== c.groups || Object.hasOwn(c, 'tags')
  c.groups = groups
  delete c.tags
  return changed
}
// Apply the same migration to sync snapshots to avoid casing-only conflicts.
export function normalizeVault(s) {
  let changed = false
  for (const c of s.contacts) changed = normalizeContact(c) || changed
  for (const table of [s.base, s.conflicts])
    for (const { value } of Object.values(table))
      changed = normalizeContact(value) || changed
  return changed
}
export const blank = () => ({
  id: uid(),
  ...Object.fromEntries(Object.keys(fields).map((f) => [f, ''])),
  phones: [],
  emails: [],
  addresses: [],
  favorite: false,
  deleted: false,
})
export function same(a, b) {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  )
}
const plain = (c) => [
  ...Object.keys(fields).map((f) => c[f] ?? ''),
  ...Object.keys(lists).map((f) =>
    c[f].map(({ label, value }) => [
      label,
      f === 'phones' ? phoneDetails(value).stored : value,
    ]),
  ),
  c.photo || '',
]
const norm = (s) => s.toLowerCase().trim().replace(/\s+/g, ' ')
export const digits = (s) => s.replace(/\D/g, '')
export function identifiers(c) {
  return [
    c.source && 'source:' + c.source,
    'name:' + norm(c.name),
    ...c.phones
      .map((x) => digits(x.value))
      .filter(Boolean)
      .map((s) => 'phone:' + s),
    ...c.emails.map((x) => 'email:' + norm(x.value)),
  ].filter(Boolean)
}
export function duplicate(a, b) {
  if (
    same(plain(a), plain(b)) &&
    (!a.source || !b.source || a.source === b.source) &&
    (a.source ||
      a.photo ||
      Object.keys(fields).some((k) => k !== 'name' && a[k]) ||
      Object.keys(lists).some((k) => a[k].length))
  )
    return 'exact'
  if (
    (a.source && a.source === b.source) ||
    norm(a.name) === norm(b.name) ||
    ['phones', 'emails'].some((f) => {
      const clean = f === 'phones' ? digits : norm
      return a[f].some(
        (x) =>
          clean(x.value) && b[f].some((y) => clean(x.value) === clean(y.value)),
      )
    })
  )
    return 'possible'
}
const escape = (s) =>
  s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&')
const unescape = (s) =>
  s.replace(/\\([nN\\,;])/g, (_, v) => (/n/i.test(v) ? '\n' : v))
const components = (s) => s.split(/(?<!\\);/).map(unescape)
function fold(line) {
  let out = '',
    length = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (length + n > 75) {
      out += '\r\n '
      length = 1
    }
    out += ch
    length += n
  }
  return out
}
export function vcard(c, photos = {}) {
  const rows = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:' + escape(c.name),
    'N:' + escape(c.name) + ';;;;',
    'UID:' + escape(c.source || c.id),
  ]
  for (const [f, k] of Object.entries({
    aliases: 'NICKNAME',
    org: 'ORG',
    title: 'TITLE',
    telegram: 'X-TELEGRAM',
    birthday: 'BDAY',
    notes: 'NOTE',
    groups: 'CATEGORIES',
  }))
    if (c[f])
      rows.push(
        k +
          ':' +
          (f === 'groups' || f === 'aliases'
            ? split(c[f]).map(escape).join(',')
            : escape(c[f])),
      )
  let i = 0
  for (const [f, k] of Object.entries({
    phones: 'TEL',
    emails: 'EMAIL',
    addresses: 'ADR',
  })) {
    for (const { label, value } of c[f]) {
      const group = `item${++i}.`
      const t = /^(home|work|cell|fax|mobile|other)$/i.test(label)
        ? `;TYPE=${label.toUpperCase()}`
        : ''
      rows.push(
        group +
          k +
          t +
          ':' +
          (f === 'addresses' ? `;;${escape(value)};;;;` : escape(value)),
        group + 'X-ABLabel:' + escape(label),
      )
    }
  }
  if (c.photo && photos[c.photo]) {
    const [mime, data] = photos[c.photo].split(',')
    rows.push(
      `PHOTO;ENCODING=b;TYPE=${mime.includes('png') ? 'PNG' : 'JPEG'}:${data}`,
    )
  }
  return [...rows, 'END:VCARD'].map(fold).join('\r\n') + '\r\n'
}
export const example = `BEGIN:VCARD
VERSION:3.0
FN:Alex Morgan
N:Morgan;Alex;;;
TEL;TYPE=CELL:+14155550123
EMAIL;TYPE=HOME:alex@example.com
ORG:Example Company
X-TELEGRAM:alex_morgan
BDAY:1990-04-12
END:VCARD`
function parseCard(text, warnings) {
  if (!/END:VCARD\s*$/i.test(text)) throw Error('Missing END:VCARD')
  const c = blank(),
    labels = new Map()
  let fallback = ''
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const i = line.indexOf(':')
    if (i < 1) throw Error('Malformed field')
    const [prop, ...params] = line.slice(0, i).split(';')
    const parts = prop.toUpperCase().split('.'),
      k = parts.pop(),
      group = parts.join('.')
    const raw = line.slice(i + 1),
      value = unescape(raw)
    const f = new Map([
      ['TEL', 'phones'],
      ['EMAIL', 'emails'],
      ['ADR', 'addresses'],
    ]).get(k)
    if (f) {
      const label =
        params
          .join(',')
          .replace(/TYPE=/gi, '')
          .split(',')
          .find((p) => !/^(pref|voice|internet)$/i.test(p)) || 'other'
      const v =
        k === 'ADR'
          ? components(raw).filter(Boolean).join(', ')
          : value.replace(/^tel:/i, '')
      if (v)
        c[f].push({ id: uid(), group, label: label.toLowerCase(), value: v })
    } else if (k === 'X-ABLABEL')
      labels.set(group, value.replace(/^_\$!<|>!\$_$/g, ''))
    else if (k === 'N') {
      const [last, first, middle, prefix, suffix] = components(raw)
      fallback = [prefix, first, middle, last, suffix].filter(Boolean).join(' ')
    } else if (k === 'X-TELEGRAM') {
      c.telegram = telegramUsername(value)
    } else if (k === 'PHOTO') {
      if (/^[a-z0-9+/]+=*$/i.test(raw))
        c.image = `data:image/${/png/i.test(params.join()) ? 'png' : 'jpeg'};base64,${raw}`
      else warnings.add('External photo')
    } else {
      const key = new Map([
        ['FN', 'name'],
        ['NICKNAME', 'aliases'],
        ['UID', 'source'],
        ['BDAY', 'birthday'],
        ['ORG', 'org'],
        ['TITLE', 'title'],
        ['CATEGORIES', 'groups'],
        ['NOTE', 'notes'],
      ]).get(k)
      if (key) c[key] = k === 'ORG' ? components(raw).join(' ') : value
      else if (!['VERSION', 'END', 'REV', 'PRODID'].includes(k)) warnings.add(k)
    }
  }
  for (const f in lists)
    for (const item of c[f]) {
      item.label = labels.get(item.group) || item.label
      delete item.group
    }
  c.name = c.name.trim() || fallback || c.org
  if (!c.name.trim()) throw Error('Missing name')
  return c
}
// CSV uses a header row. Additional labeled values use JSON arrays for lossless round trips.
const columns = [...Object.keys(fields), ...Object.keys(lists), 'favorite']
export function csv(contacts) {
  return [
    columns.join(','),
    ...contacts.map((c) =>
      columns
        .map((f) => {
          const v = lists[f]
            ? JSON.stringify(c[f].map(({ label, value }) => ({ label, value })))
            : String(c[f] ?? '')
          return '"' + v.replace(/^[=+@\-]/, "'$&").replace(/"/g, '""') + '"'
        })
        .join(','),
    ),
  ].join('\r\n')
}
function rows(text) {
  const result = [],
    row = []
  let s = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        s += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (ch === ',' || ch === '\n')) {
      row.push(s)
      s = ''
      if (ch === '\n') result.push(row.splice(0))
    } else s += ch
  }
  if (quoted) throw Error('Unclosed CSV quote')
  result.push([...row, s])
  return result
}
export function parse(text) {
  text = text.trim().replace(/\r\n?/g, '\n')
  const warnings = new Set(),
    records = []
  const add = (fn) => {
    try {
      const contact = fn()
      normalizeContact(contact)
      for (const phone of contact.phones)
        phone.value = phoneDetails(phone.value).stored
      records.push({ contact })
    } catch (e) {
      records.push({ error: e.message })
    }
  }
  if (/^BEGIN:VCARD/im.test(text)) {
    for (const t of text
      .replace(/\n[ \t]/g, '')
      .split(/^BEGIN:VCARD[ \t]*$/im)
      .slice(1))
      add(() => parseCard(t, warnings))
  } else {
    const [header, ...data] = rows(text)
    for (const row of data.filter((r) => r.some(Boolean)))
      add(() => {
        const c = blank()
        header.forEach((h, i) => {
          const k = h.trim().toLowerCase(),
            v = (row[i] || '').replace(/^'(?=[=+@-])/, '')
          const f = ['phone', 'email', 'address'].includes(k)
            ? k + (k === 'address' ? 'es' : 's')
            : k
          if (!columns.includes(f)) {
            warnings.add(k)
            return
          }
          if (lists[f]) {
            if (v)
              for (const item of v.startsWith('[')
                ? JSON.parse(v)
                : [{ value: v, label: 'other' }])
                c[f].push({
                  id: uid(),
                  value: String(item.value),
                  label: String(item.label),
                })
          } else if (f === 'telegram') c.telegram = telegramUsername(v)
          else c[f] = f === 'favorite' ? v === 'true' : v
        })
        if (!c.name.trim()) throw Error('Missing name')
        return c
      })
  }
  if (!records.length)
    throw Error('Paste complete vCards or CSV with a header row.')
  return { records, warnings: [...warnings] }
}

// Stable sorting keeps legacy numbers in their original order.
const newestPhone = (a, b) => (b.editedAt || 0) - (a.editedAt || 0)
const samePhone = (a, b) => a && b && a.label === b.label && a.value === b.value

export function updatedPhones(previous, phones, edits) {
  const saved = new Map(previous.map((phone) => [phone.id, phone]))
  const now = Date.now()
  return phones
    .map((phone) => {
      const old = saved.get(phone.id)
      const value = phoneDetails(phone.value).stored
      if (
        old &&
        old.label === phone.label &&
        phoneDetails(old.value).stored === value
      )
        return old
      return { ...phone, value, editedAt: edits.get(phone.id) ?? now }
    })
    .sort(newestPhone)
}

// Three-way comparison. A removed list item is represented by undefined.
export function merge(base, local, remote, choices = {}) {
  const conflicts = []
  function pick(path, b, l, r, force = false) {
    if (same(l, r)) return l
    if (!force && same(b, l)) return r
    if (!force && same(b, r)) return l
    if (Object.hasOwn(choices, path)) return choices[path]
    conflicts.push({ path, b, l, r })
    return l
  }
  if (!base || local.deleted !== remote.deleted || local.deleted) {
    if (local.deleted && remote.deleted) return { result: remote, conflicts }
    const result = pick('contact', base, local, remote)
    return { result, conflicts }
  }
  const result = { id: local.id }
  for (const field of new Set([
    ...Object.keys(local),
    ...Object.keys(remote),
    ...Object.keys(base),
  ])) {
    if (Object.hasOwn(lists, field)) {
      const ids = new Set([...local[field], ...remote[field]].map((x) => x.id))
      result[field] = [...ids].flatMap((id) => {
        const [b, l, r] = [base, local, remote].map((c) =>
          c[field].find((x) => x.id === id),
        )
        // A timestamp alone must never create a conflict or decide between different numbers.
        if (field === 'phones') {
          if (samePhone(l, r)) return newestPhone(l, r) <= 0 ? l : r
          if (samePhone(b, l)) return r ?? []
          if (samePhone(b, r)) return l ?? []
        }
        return pick(field + ':' + id, b, l, r) ?? []
      })
      if (field === 'phones') result[field].sort(newestPhone)
    } else {
      const value = pick(field, base[field], local[field], remote[field])
      if (value !== undefined) result[field] = value
    }
  }
  return { result, conflicts }
}
