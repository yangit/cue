const version = self.contactsVersion
const workers = navigator.serviceWorker
let status = 'checking'
let available
let busy = false
let checking = false
let probe

const button = (action, icon, label, title, disabled) =>
  `<button type="button" data-a="${action}" ${disabled ? 'disabled' : ''} title="${title}">
      <svg class="icon" aria-hidden="true"><use href="icons.svg#${icon}"/></svg>${label}
    </button>`

export function updatePanel() {
  const label = {
    checking: 'Checking server…',
    offline: 'Server offline · cached version',
    online: 'Server online',
    update: `Update available · v${available}`,
  }[checking ? 'checking' : status]
  return `<div class="release">
    <span>v${version}</span>
    <span role="status" class="server ${checking ? 'checking' : status}">${label}</span>
    ${button('check-server', 'cloud', checking ? 'Checking…' : 'Check', 'Check the server for a new version', busy || checking)}
    ${button('reload', 'refresh-cw', busy ? 'Reloading…' : 'Reload', 'Download the latest files from the server and reload', busy)}
  </div>`
}

// Manual check: only updates the status line, never reloads.
export async function checkNow() {
  if (busy || checking) return
  checking = true
  paint()
  try {
    await checkServer()
  } finally {
    checking = false
    paint()
  }
}

function paint() {
  const panel = document.querySelector('.release')
  if (panel) panel.outerHTML = updatePanel()
}

async function checkServer() {
  probe?.abort()
  const request = new AbortController()
  probe = request
  const timer = setTimeout(() => request.abort(), 6000)
  try {
    // The query excludes this probe from the worker's exact static URL list.
    const response = await fetch(`./version.js?check=${Date.now()}`, {
      cache: 'no-store',
      signal: request.signal,
      redirect: 'error',
    })
    if (!response.ok) throw Error()
    const match = (await response.text()).match(
      /self\.contactsVersion\s*=\s*['"](\d+\.\d+\.\d+)['"]/,
    )
    if (!match) throw Error()
    if (probe !== request) return
    available = match[1]
    status = available === version ? 'online' : 'update'
  } catch {
    if (probe !== request) return
    status = 'offline'
  } finally {
    clearTimeout(timer)
    if (probe === request) {
      probe = null
      paint()
    }
  }
}

export function watchServer() {
  const check = () => {
    if (!busy && !document.hidden) checkServer()
  }
  check()
  window.addEventListener('online', check)
  window.addEventListener('offline', check)
  document.addEventListener('visibilitychange', check)
  setInterval(check, 30000)
  if (workers)
    workers.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
      // An existing installation can still launch offline.
      if (!workers.controller) console.warn('Offline installation unavailable.')
    })
}

function waitForWorker(worker, states) {
  return new Promise((resolve, reject) => {
    function changed() {
      if (!states.includes(worker.state) && worker.state !== 'redundant') return
      worker.removeEventListener('statechange', changed)
      if (worker.state === 'redundant') reject(Error('Installation failed'))
      else resolve()
    }
    worker.addEventListener('statechange', changed)
    changed()
  })
}

async function refreshBundle() {
  const registration = await workers.register('./sw.js', {
    updateViaCache: 'none',
  })
  if (!registration.installing) await registration.update()
  const worker =
    registration.installing || registration.waiting || registration.active
  await waitForWorker(worker, ['installed', 'activating', 'activated'])
  const refresh = worker.state !== 'installed'
  const channel = new MessageChannel()
  try {
    await new Promise((resolve, reject) => {
      channel.port1.onmessage = ({ data }) =>
        data ? resolve() : reject(Error('Download failed'))
      worker.postMessage({ type: 'reload-app', version: available, refresh }, [
        channel.port2,
      ])
    })
    await waitForWorker(worker, ['activated'])
  } finally {
    channel.port1.close()
  }
}

export async function reloadApp(beforeReload) {
  if (busy) return
  busy = true
  paint()
  try {
    await checkServer()
    if (status === 'offline')
      throw Error(
        'Reload failed: server unavailable. Still using the cached version.',
      )
    if (workers) {
      let timeout
      try {
        await Promise.race([
          refreshBundle(),
          new Promise((_, reject) => {
            timeout = setTimeout(reject, 30000)
          }),
        ])
      } catch {
        throw Error('Update failed. The current app is still open. Try again.')
      } finally {
        clearTimeout(timeout)
      }
    }
    await beforeReload()
    location.reload()
  } finally {
    busy = false
    paint()
  }
}
