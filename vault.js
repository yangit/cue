export const uid = () => crypto.randomUUID()
export const bytes = (s) => new TextEncoder().encode(s)
export function b64(buffer) {
  const view = new Uint8Array(buffer)
  let s = ''
  for (let i = 0; i < view.length; i += 16384)
    s += String.fromCharCode(...view.subarray(i, i + 16384))
  return btoa(s)
}
const decode = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
const random = (length) => crypto.getRandomValues(new Uint8Array(length))
const aes = (raw) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function seal(key, scope, value) {
  const iv = random(12)
  return {
    iv: b64(iv),
    data: b64(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: bytes('contacts:1:' + scope) },
        key,
        bytes(JSON.stringify(value)),
      ),
    ),
  }
}
export async function open(key, scope, packet) {
  const raw = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: decode(packet.iv),
      additionalData: bytes('contacts:1:' + scope),
    },
    key,
    decode(packet.data),
  )
  return JSON.parse(new TextDecoder().decode(raw))
}
async function derive(password, h) {
  if (h.version !== 1 || h.rounds !== 600000 || !validID(h.id))
    throw Error('Unsupported vault format.')
  const input = await crypto.subtle.importKey(
    'raw',
    bytes(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: decode(h.salt),
      iterations: h.rounds,
    },
    input,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export const validID = (id) =>
  typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
export async function create(password) {
  const h = { version: 1, id: uid(), rounds: 600000, salt: b64(random(16)) }
  const raw = random(32)
  h.wrap = await seal(await derive(password, h), h.id, b64(raw))
  return { header: h, key: await aes(raw) }
}
async function passwordKey(password, h) {
  const k = await derive(password, h)
  try {
    return await open(k, h.id, h.wrap)
  } catch {
    throw Error('Incorrect password or damaged vault.')
  }
}
export async function unlock(password, h) {
  return aes(decode(await passwordKey(password, h)))
}

async function deviceKey(device, signal) {
  const assertion = await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: decode(device.id) }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: decode(device.salt) } } },
    },
  })
  const secret = assertion.getClientExtensionResults().prf?.results?.first
  const flags = new Uint8Array(assertion.response.authenticatorData)[32]
  if (!(flags & 4) || b64(assertion.rawId) !== device.id)
    throw Error('The selected passkey did not verify your identity.')
  if (!secret || secret.byteLength !== 32)
    throw Error(
      'This browser or passkey provider did not return a PRF key. Try another provider or use your vault password.',
    )
  return aes(secret)
}
export async function createPasskey(header, signal) {
  const credential = await navigator.credentials.create({
    signal,
    publicKey: {
      challenge: random(32),
      rp: { name: 'Cue' },
      user: {
        id: random(32),
        name: 'Cue ' + header.id.slice(0, 8),
        displayName: 'Cue vault',
      },
      pubKeyCredParams: [-7, -257].map((alg) => ({ type: 'public-key', alg })),
      authenticatorSelection: {
        userVerification: 'required',
        residentKey: 'preferred',
      },
      extensions: { prf: {} },
    },
  })
  if (credential.getClientExtensionResults().prf?.enabled === false)
    throw Error(
      'This passkey does not support PRF. Choose another passkey provider or use your vault password.',
    )
  return { id: b64(credential.rawId), salt: b64(random(32)) }
}
async function unwrapDevice({ device, header }, wrappingKey) {
  return aes(
    decode(await open(wrappingKey, header.id + ':device', device.wrap)),
  )
}
export async function deviceUnlock(record, signal) {
  return unwrapDevice(record, await deviceKey(record.device, signal))
}

// Both WebAuthn calls must start directly from a user gesture on Safari.
// Only the wrapped key and public credential parameters leave this closure.
export async function prepareEnrollment(password, header) {
  const raw = await passwordKey(password, header)
  return async (credential, signal, stage) => {
    const wrappingKey = await deviceKey(credential, signal)
    stage('Wrapping the vault key')
    const device = {
      ...credential,
      wrap: await seal(wrappingKey, header.id + ':device', raw),
    }
    return {
      device,
      async verifySaved() {
        const saved = await load()
        if (
          saved?.header.id !== header.id ||
          saved.device?.id !== device.id ||
          saved.device.salt !== device.salt
        )
          throw Error('The saved passkey was not found in this browser.')
        const key = await unwrapDevice(saved, wrappingKey)
        await open(key, header.id, saved.packet)
      },
    }
  }
}
export const empty = () => ({
  contacts: [],
  photos: {},
  base: {},
  conflicts: {},
  pending: {},
})
export async function backup(key, header, state) {
  const { contacts, photos, conflicts, base } = state
  return {
    header,
    packet: await seal(key, header.id + ':backup', {
      contacts,
      photos,
      conflicts,
      base,
    }),
  }
}
let database
async function db() {
  return (database ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(
      'PrivateContacts:' + new URL('.', location.href).pathname,
      1,
    )
    r.onupgradeneeded = () => r.result.createObjectStore('vault')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
}
export async function load() {
  const d = await db()
  return new Promise((resolve, reject) => {
    const req = d.transaction('vault').objectStore('vault').get('current')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
// One atomic encrypted snapshot includes pending operations, credentials and sync baselines.
export async function commit(previous, next) {
  const d = await db()
  return new Promise((resolve, reject) => {
    const tx = d.transaction('vault', 'readwrite')
    const store = tx.objectStore('vault')
    const req = store.get('current')
    req.onsuccess = () => {
      if (req.result?.revision !== previous?.revision) {
        tx.abort()
        return
      }
      if (next) store.put(next, 'current')
      else store.delete('current')
    }
    tx.oncomplete = resolve
    tx.onabort = () =>
      reject(
        tx.error ||
          Error('Vault changed in another tab. Reload before continuing.'),
      )
  })
}
