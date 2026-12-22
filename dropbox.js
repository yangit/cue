import { uid, bytes, b64, validID, seal, open } from './vault.js'
import { merge, same, normalizeContact } from './contacts.js'

// Public OAuth client ID for Cue. Self-hosters should use their own App Folder key.
const appKey = 'txoo8gwrzk7oart'
export const callback = new URL('./', import.meta.url).href
export async function authorize(remember) {
  const verifier = uid() + uid(),
    state = uid()
  const challenge = b64(await crypto.subtle.digest('SHA-256', bytes(verifier)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  sessionStorage.setItem(
    'oauth',
    JSON.stringify({ verifier, state, client: appKey, remember }),
  )
  location.assign(
    'https://www.dropbox.com/oauth2/authorize?' +
      new URLSearchParams({
        client_id: appKey,
        redirect_uri: callback,
        response_type: 'code',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        token_access_type: remember ? 'offline' : 'online',
      }),
  )
}
async function token(params, signal) {
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    signal,
    body: new URLSearchParams(params),
  })
  if (!res.ok) throw Error('Dropbox authorization expired. Connect again.')
  return res.json()
}
export async function exchange(query) {
  const config = JSON.parse(sessionStorage.getItem('oauth') || 'null')
  sessionStorage.removeItem('oauth')
  if (!config || config.state !== query.get('state') || !query.has('code'))
    throw Error('Dropbox connection cancelled or invalid.')
  const { client, verifier, remember } = config
  const data = await token({
    grant_type: 'authorization_code',
    code: query.get('code'),
    client_id: client,
    redirect_uri: callback,
    code_verifier: verifier,
  })
  return {
    access: data.access_token,
    auth: { client, refresh: remember ? data.refresh_token : undefined },
  }
}
export async function refresh(auth, signal) {
  if (!auth?.refresh) throw Error('Connect Dropbox to sync.')
  return (
    await token(
      {
        grant_type: 'refresh_token',
        client_id: auth.client,
        refresh_token: auth.refresh,
      },
      signal,
    )
  ).access_token
}
export function api(access, signal) {
  async function request(endpoint, args, body, attempt = 0) {
    const download = endpoint === 'files/download',
      upload = endpoint === 'files/upload',
      content = download || upload
    const headers = { Authorization: 'Bearer ' + access }
    if (content) headers['Dropbox-API-Arg'] = JSON.stringify(args)
    if (upload) headers['Content-Type'] = 'application/octet-stream'
    if (!content) headers['Content-Type'] = 'application/json'
    const res = await fetch(
      `https://${content ? 'content' : 'api'}.dropboxapi.com/2/` + endpoint,
      {
        method: 'POST',
        headers,
        signal,
        body: download ? undefined : JSON.stringify(upload ? body : args),
      },
    )
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          1000 * (Number(res.headers.get('Retry-After')) || 2 ** attempt),
        ),
      )
      return request(endpoint, args, body, attempt + 1)
    }
    if (!res.ok) {
      const info = await res.json().catch(() => ({}))
      const code = info.error_summary || ''
      throw Object.assign(
        Error(
          res.status === 401
            ? 'Dropbox session expired. Reconnect.'
            : `Dropbox: ${code || res.status}`,
        ),
        { code, status: res.status },
      )
    }
    if (download)
      return {
        data: await res.json(),
        rev: JSON.parse(res.headers.get('Dropbox-API-Result')).rev,
      }
    return endpoint === 'auth/token/revoke' ? null : res.json()
  }
  const get = (path) => request('files/download', { path })
  const put = (path, data, rev) =>
    request(
      'files/upload',
      {
        path,
        mode: rev ? { '.tag': 'update', update: rev } : 'add',
        autorename: false,
        strict_conflict: true,
      },
      data,
    )
  return {
    get,
    put,
    account: async () =>
      (await request('users/get_current_account', null)).account_id,
    revoke: () => request('auth/token/revoke', null),
    list: (cursor) =>
      cursor
        ? request('files/list_folder/continue', { cursor })
        : request('files/list_folder', { path: '' }),
    header: async () => {
      try {
        return (await get('/vault.json')).data
      } catch (e) {
        if (!e.code?.includes('not_found')) throw e
        return null
      }
    },
  }
}
// A random checkpoint avoids depending on device clocks. Dropbox revision
// checks prevent simultaneous sign-outs from overwriting one another.
export async function checkpoint(box, key, header, rotate = false) {
  const path = '/session.json'
  const scope = header.id + ':session'
  let record
  try {
    record = await box.get(path)
  } catch (e) {
    if (!e.code?.includes('path/not_found')) throw e
  }
  if (!rotate) return record ? open(key, scope, record.data) : null
  if (!same(await box.header(), header)) throw Error('Dropbox vault mismatch.')
  const next = uid()
  await box.put(path, await seal(key, scope, next), record?.rev)
  return next
}
export function edited(s, c) {
  normalizeContact(c)
  const index = s.contacts.findIndex((x) => x.id === c.id)
  if (index < 0 || !same(s.contacts[index], c)) s.contactsUpdatedAt = Date.now()
  if (index < 0) s.contacts.push(c)
  else s.contacts[index] = c
  s.pending[c.id] = true
}
export async function synchronize(
  box,
  key,
  header,
  read,
  save,
  report = () => {},
) {
  report({ phase: 'Checking Dropbox' })
  if ((await box.account()) !== read().account)
    throw Error('Different Dropbox account. Sync stopped.')
  const remote = await box.header()
  if (!same(remote, header))
    throw Error('Dropbox vault missing or changed. Sync stopped.')
  const path = (id) => `/c-${id}.json`
  async function downloadChange(id) {
    const { rev, data } = await box.get(path(id))
    const r = await open(key, header.id + ':' + id, data)
    if (r.id !== id) throw Error('Contact identity mismatch.')
    normalizeContact(r)
    let image
    if (r.photo && !read().photos[r.photo]) {
      if (!validID(r.photo)) throw Error('Invalid photo ID.')
      image = await open(
        key,
        header.id + ':photo:' + r.photo,
        (await box.get('/p-' + r.photo)).data,
      )
    }
    return (s) => {
      if (image) s.photos[r.photo] = image
      const local = s.contacts.find((c) => c.id === id)
      const { result, conflicts } = local
        ? merge(s.base[id]?.value, local, r)
        : { result: r, conflicts: [] }
      if (conflicts.length) {
        s.conflicts[id] = { value: r, rev }
        return
      }
      edited(s, result)
      delete s.conflicts[id]
      s.base[id] = { value: r, rev }
      if (same(result, r)) delete s.pending[id]
    }
  }
  let cursor = read().cursor,
    page
  do {
    try {
      page = await box.list(cursor)
    } catch (e) {
      if (!cursor || !e.code?.startsWith('reset')) throw e
      cursor = null
      continue
    }
    const ids = new Set()
    for (const entry of page.entries) {
      const id = entry.name.match(/^c-([a-f0-9-]{36})\.json$/)?.[1]
      if (
        !id ||
        entry['.tag'] !== 'file' ||
        read().base[id]?.rev === entry.rev ||
        read().conflicts[id]?.rev === entry.rev
      )
        continue
      ids.add(id)
    }
    // Keep first sync bounded and avoid rewriting the encrypted vault once per download.
    const pending = [...ids]
    if (pending.length)
      report({ phase: 'Downloading', done: 0, total: ids.size })
    while (pending.length) {
      const changes = await Promise.all(
        pending.splice(0, 6).map(downloadChange),
      )
      await save((s) => changes.forEach((apply) => apply(s)))
      report({
        phase: 'Downloading',
        done: ids.size - pending.length,
        total: ids.size,
      })
    }
    cursor = page.cursor
    await save((s) => {
      s.cursor = cursor
    })
  } while (!page || page.has_more)
  const uploads = Object.keys(read().pending).filter(
    (id) => !read().conflicts[id],
  )
  let uploaded = 0
  if (uploads.length)
    report({ phase: 'Uploading', done: 0, total: uploads.length })
  for (const id of uploads) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const s = read()
      if (!s.pending[id] || s.conflicts[id]) break
      const c = s.contacts.find((x) => x.id === id)
      if (c.photo && s.base[id]?.value.photo !== c.photo) {
        const p = '/p-' + c.photo,
          scope = header.id + ':photo:' + c.photo
        try {
          await box.put(p, await seal(key, scope, s.photos[c.photo]))
        } catch (e) {
          if (
            !e.code?.includes('conflict') ||
            (await open(key, scope, (await box.get(p)).data)) !==
              s.photos[c.photo]
          )
            throw e
        }
      }
      try {
        const { rev } = await box.put(
          path(id),
          await seal(key, header.id + ':' + id, c),
          s.base[id]?.rev,
        )
        await save((next) => {
          next.base[id] = { value: c, rev }
          if (
            same(
              c,
              next.contacts.find((x) => x.id === id),
            )
          )
            delete next.pending[id]
        })
        uploaded++
        break
      } catch (e) {
        if (!e.code?.includes('conflict') || attempt === 3) throw e
        await save(await downloadChange(id))
      }
    }
    report({ phase: 'Uploading', done: uploaded, total: uploads.length })
  }
  await save((s) => {
    s.last = Date.now()
  })
}
