import { validID, uid } from './vault.js'
import { fields, lists, same, normalizeVault } from './contacts.js'
import { edited } from './dropbox.js'

export function validateBackup({
  contacts,
  photos,
  base = {},
  conflicts = {},
}) {
  const invalid = () => {
    throw Error('Invalid or incomplete Cue backup.')
  }
  if (!Array.isArray(contacts) || !photos || typeof photos !== 'object')
    invalid()
  const ids = new Set()
  function check(c) {
    if (
      !validID(c?.id) ||
      !c.name ||
      Object.keys(fields).some((f) => typeof (c[f] ?? '') !== 'string')
    )
      invalid()
    for (const f in lists)
      if (
        !Array.isArray(c[f]) ||
        c[f].some(
          (x) =>
            !validID(x.id) ||
            typeof x.value !== 'string' ||
            typeof x.label !== 'string',
        )
      )
        invalid()
    if (
      c.photo &&
      (!validID(c.photo) ||
        !/^data:image\/(jpeg|png);base64,[a-z0-9+/]+=*$/i.test(photos[c.photo]))
    )
      invalid()
  }
  for (const c of contacts) {
    check(c)
    if (ids.has(c.id)) invalid()
    ids.add(c.id)
  }
  for (const table of [base, conflicts]) {
    for (const [id, entry] of Object.entries(table)) {
      if (!ids.has(id) || entry.value?.id !== id) invalid()
      check(entry.value)
    }
  }
  const restored = { contacts, photos, base, conflicts }
  normalizeVault(restored)
  return restored
}

export function restoreContacts(s, backup, replace) {
  if (Object.keys(s.conflicts).length || Object.keys(backup.conflicts).length)
    throw Error(
      'Resolve sync conflicts first, or restore the backup in an empty profile.',
    )
  const existing = new Map(s.contacts.map((c) => [c.id, c]))
  const incoming = new Set(backup.contacts.map((c) => c.id))
  if (replace) {
    for (const c of existing.values())
      if (!incoming.has(c.id) && !c.deleted) edited(s, { ...c, deleted: true })
  }
  for (const c of backup.contacts) {
    const local = existing.get(c.id)
    if (local && (!replace || same(local, c))) continue
    if (c.photo) {
      if (s.photos[c.photo] && s.photos[c.photo] !== backup.photos[c.photo])
        throw Error('Photo identity mismatch.')
      s.photos[c.photo] = backup.photos[c.photo]
    }
    // Explicit recovery from a backup must not undo the old ID's deletion.
    edited(s, s.purged?.[c.id] ? { ...c, id: uid() } : c)
  }
}
