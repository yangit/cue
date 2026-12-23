importScripts('./version.js')
const prefix = 'private-contacts:' + self.registration.scope
const cacheName = prefix + 'v' + self.contactsVersion
const assets = [
  './',
  'index.html',
  'version.js',
  'updates.js',
  'main.js',
  'vault.js',
  'contacts.js',
  'search.js',
  'groups.js',
  'restore.js',
  'phones.js',
  'phone-metadata.js',
  'dropbox.js',
  'style.css',
  'icon.png',
  'icon.svg',
  'icons.svg',
  'book.svg',
  'manifest.webmanifest',
].map((path) => new URL(path, self.registration.scope).href)
const versionUrl = new URL('version.js', self.registration.scope).href
async function download() {
  // The CDN caches files for up to 10 minutes after a release, so plain URLs can
  // return the previous main.js beside the new version.js. A unique query
  // bypasses both the CDN and the browser cache.
  const stamp = `v=${self.contactsVersion}-${Date.now()}`
  const responses = await Promise.all(
    assets.map(async (url) => {
      const response = await fetch(`${url}?${stamp}`, { cache: 'reload' })
      if (!response.ok) throw Error(`Download failed: ${url}`)
      return response
    }),
  )
  // Never cache a mixed bundle; a failed install keeps the current app.
  const fetched = await responses[assets.indexOf(versionUrl)].clone().text()
  if (!fetched.includes(`'${self.contactsVersion}'`))
    throw Error('Server returned a different version')
  // Write only after every file downloaded, so a failure leaves the cache intact.
  const cache = await caches.open(cacheName)
  await Promise.all(assets.map((url, i) => cache.put(url, responses[i])))
}
self.addEventListener('install', (event) => {
  event.waitUntil(download())
})
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'reload-app') return
  const port = event.ports[0]
  event.waitUntil(
    (async () => {
      try {
        if (event.data.version !== self.contactsVersion)
          throw Error('Version mismatch')
        if (event.data.refresh) await download()
        else await self.skipWaiting()
        port.postMessage(true)
      } catch {
        port.postMessage(false)
      }
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(prefix) && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && assets.includes(event.request.url)) {
    event.respondWith(
      caches
        .open(cacheName)
        .then(
          async (cache) =>
            (await cache.match(event.request)) || fetch(event.request),
        ),
    )
  }
})
