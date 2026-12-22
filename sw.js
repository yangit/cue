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
async function download() {
  const cache = await caches.open(cacheName)
  // addAll is atomic: a failed request leaves the previous offline bundle intact.
  await cache.addAll(assets.map((url) => new Request(url, { cache: 'reload' })))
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
