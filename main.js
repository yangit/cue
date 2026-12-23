import { updatePanel, watchServer, reloadApp, checkNow } from './updates.js'
import { phoneDetails } from './phones.js'
import { searchContacts } from './search.js'
import { groupNames, groupPicker } from './groups.js'
import { validateBackup, restoreContacts } from './restore.js'
import {
  uid,
  create,
  unlock,
  deviceUnlock,
  createPasskey,
  prepareEnrollment,
  empty,
  load,
  commit,
  seal,
  open,
  backup,
} from './vault.js'
import {
  lists,
  fields,
  groupKey,
  normalizeVault,
  telegramUsername,
  updatedPhones,
  blank,
  birthdays,
  split,
  duplicate,
  identifiers,
  parse,
  example,
  vcard,
  csv,
  merge,
  same,
} from './contacts.js'
import {
  api,
  edited,
  purgeTrash,
  authorize,
  exchange,
  callback,
  refresh,
  synchronize,
  checkpoint,
} from './dropbox.js'

const $ = (s) => document.querySelector(s)
const root = $('#root'),
  modal = $('dialog')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        ch
      ],
  )
const icon = (name) =>
  name === 'dropbox'
    ? `<svg class="icon db" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2 12 6 6 10 0 6ZM18 2 24 6 18 10 12 6ZM6 10 12 14 6 18 0 14ZM18 10 24 14 18 18 12 14ZM12 15 18 19 12 23 6 19Z"/></svg>`
    : `<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`
const btn = (a, label, i = '', cls = '', data = '') =>
  `<button type="button" class="${cls}" data-a="${a}" data-value="${esc(data)}">${i ? icon(i) : ''}${esc(label)}</button>`
const tool = (a, label, i, cls = '', data = '') =>
  `<button type="button" class="tool ${cls}" data-a="${a}" data-value="${esc(data)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(i)}</button>`
const input = (label, name, value = '', type = 'text', extra = '') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`
const submit = (label) =>
  `<button class="primary" type="submit">${label}</button>`
const actions = (label) =>
  `<footer>${btn('close', 'Cancel')}${submit(label)}</footer>`
const count = (obj) => Object.keys(obj).length
let disk,
  key,
  state,
  access,
  authResult,
  passwordVerified = false,
  demo = false,
  selected,
  filter = 'All Contacts',
  group = false,
  search = '',
  timer,
  toastTimer,
  queue = Promise.resolve(),
  syncing = false,
  progress,
  syncTimer,
  problem = '',
  lastActivity = Date.now()
let onsubmit, review, enrollmentAbort
const controller = new AbortController()
const current = () => state.contacts.find((c) => c.id === selected)
function notify(text) {
  const t = $('#toast')
  t.hidden = false
  t.textContent = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.hidden = true), 4500)
}
function close() {
  // The native close event may fire after the next dialog has already opened.
  enrollmentAbort?.abort()
  enrollmentAbort = null
  modal.close()
  modal.replaceChildren()
  onsubmit = review = null
}
function dialog(title, content, handler, wide = false) {
  modal.className = wide ? 'wide' : ''
  modal.innerHTML = `<form><header><h2>${esc(title)}</h2>${tool('close', 'Close', 'x')}</header><section>${content}<p role="alert"></p></section></form>`
  onsubmit = handler
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  modal.querySelector('[autofocus]')?.focus()
}
function fail(e) {
  const msg =
    e.name === 'OperationError'
      ? 'Unable to decrypt data. Check the password and backup.'
      : e.message
  if (modal.open) modal.querySelector('[role=alert]').textContent = msg
  else notify(msg)
}
modal.addEventListener('cancel', (e) => {
  e.preventDefault()
  close()
})
modal.addEventListener('submit', async (e) => {
  e.preventDefault()
  const b = e.submitter
  if (b) b.disabled = true
  try {
    await onsubmit?.(new FormData(e.target))
  } catch (err) {
    fail(err)
  } finally {
    if (b) b.disabled = false
  }
})
const canRemember =
  !!window.PublicKeyCredential &&
  !!navigator.credentials?.create &&
  !!navigator.credentials?.get
const deviceIssueKey = 'cue:deviceIssue:' + new URL(callback).pathname
function deviceStatus() {
  const issue = sessionStorage.getItem(deviceIssueKey)
  const status = !canRemember
    ? 'WebAuthn unavailable in this browser'
    : disk.device
      ? 'Enabled'
      : 'Not configured'
  return `<p><strong>Biometric unlock: ${status}</strong>${issue ? `<br>${esc(issue)}` : ''}</p>`
}
function enrollmentDialog(wrap) {
  const abort = new AbortController()
  let credential, step
  const stage = (text) => {
    step = text
  }
  function show() {
    dialog(
      'Remember this device',
      credential
        ? `<p>Passkey created. Select <strong>Verify passkey</strong> and approve the next prompt to finish enabling unlock on this browser.</p>${actions('Verify passkey')}`
        : `<p>Create a passkey, then verify it in a second prompt. Choose a provider that supports PRF. Your device may use biometrics or a PIN.</p>${actions('Create passkey')}`,
      async () => {
        const form = modal.querySelector('form')
        try {
          if (!credential) {
            step = 'Creating a PRF passkey'
            credential = await createPasskey(disk.header, abort.signal)
            if (form.isConnected) show()
            return
          }
          step = 'Verifying the passkey and requesting PRF'
          const { device, verifySaved } = await wrap(
            credential,
            abort.signal,
            stage,
          )
          if (!form.isConnected) return
          step = 'Saving the wrapped key'
          await save(() => {}, { device })
          step = 'Reading back and decrypting the saved vault'
          try {
            await verifySaved()
          } catch (e) {
            await save(() => {}, { device: null })
            throw e
          }
          sessionStorage.removeItem(deviceIssueKey)
          if (!form.isConnected) return
          close()
          notify('Biometric unlock verified and enabled on this browser.')
        } catch (e) {
          if (!form.isConnected) return
          const reason =
            e.name === 'NotAllowedError'
              ? 'The browser blocked the request, it timed out, or verification was cancelled.'
              : e.message
          const issue = `${step}: ${reason}`
          sessionStorage.setItem(deviceIssueKey, issue)
          throw Error(issue)
        }
      },
    )
  }
  show()
  enrollmentAbort = abort
}
const rememberOption = canRemember
  ? `<label class="check"><input type="checkbox" name="device">Remember me on this device</label><small>Set up a passkey for future unlocks with biometrics or a device PIN.</small>`
  : ''
const forceOption = `<label class="check"><input type="checkbox" name="force">Force logout other devices</label><small>Requires Dropbox. Other Cue 2 devices lock when they next connect.</small>`
const tabs = new BroadcastChannel('cue:' + new URL(callback).pathname)
tabs.onmessage = ({ data }) => {
  if (disk && data === disk.header.id) lock()
}
async function forgetAndLock(remote = false) {
  if (remote) sessionStorage.setItem('signedOut', '1')
  try {
    await queue
    const latest = await load()
    if (latest?.device && latest.header.id === disk.header.id)
      await commit(latest, { ...latest, revision: uid(), device: null })
    tabs.postMessage(disk.header.id)
  } finally {
    lock()
  }
}
async function login(password, remember, force) {
  const original = disk
  const k =
    password == null
      ? await deviceUnlock(original, controller.signal)
      : await unlock(password, original.header)
  const s = await open(k, original.header.id, original.packet)
  let token,
    generation = s.generation ?? null
  if (force && (!s.account || !s.auth?.refresh || !navigator.onLine))
    throw Error(
      'Connect Dropbox and use Force logout in Settings while online.',
    )
  if (
    s.account &&
    s.auth?.refresh &&
    navigator.onLine &&
    (!authResult || force)
  ) {
    try {
      const signal = force ? controller.signal : AbortSignal.timeout(8000)
      token = await refresh(s.auth, signal)
      generation = await checkpoint(
        api(token, signal),
        k,
        original.header,
        force,
      )
    } catch (e) {
      if (
        force ||
        (password == null &&
          !(e instanceof TypeError) &&
          e.name !== 'TimeoutError')
      )
        throw e
    }
  }
  const changed = generation !== (s.generation ?? null)
  if (changed && password == null) return forgetAndLock(true)
  const device = changed && !force ? null : original.device
  const enrollment = remember
    ? await prepareEnrollment(password, original.header)
    : null
  controller.signal.throwIfAborted()
  const migrated = normalizeVault(s)
  if (
    migrated ||
    changed ||
    device !== original.device ||
    original.linked == null
  ) {
    s.generation = generation
    const next = {
      ...original,
      device,
      linked: !!s.account,
      revision: uid(),
      packet: await seal(k, original.header.id, s),
    }
    await commit(original, next)
    disk = next
  } else if ((await load())?.revision !== original.revision) {
    throw Error('Vault changed in another tab. Reload before unlocking.')
  }
  if (changed) tabs.postMessage(original.header.id)
  passwordVerified = password != null
  access = token
  key = k
  state = s
  if (password == null) sessionStorage.removeItem(deviceIssueKey)
  start()
  if (enrollment) enrollmentDialog(enrollment)
  if (force) notify('Other devices will lock on their next Dropbox check.')
}
function welcome() {
  const locked = !!disk
  root.innerHTML = `<div class="welcome"><div class="welcomeContent"><div class="intro">
 <div class="art"><div class="orbit"></div><img src="book.svg" alt=""></div>
 <div class="setup"><h1>Private Contacts</h1>
 ${
   locked
     ? `<p>${authResult ? 'Unlock to finish connecting Dropbox.' : disk.device ? 'Verify on this device or enter your vault password.' : 'Enter your password to unlock your contacts.'}</p>
 <form id="unlock">
 ${disk.device ? btn('device', 'Unlock with biometrics', '', 'secondary') : ''}
 ${input('Vault password', 'password', '', 'password', 'required autocomplete="current-password"' + (disk.device ? '' : ' autofocus'))}
 ${!disk.device ? rememberOption : ''}
 ${disk.linked !== false ? forceOption : ''}
 ${submit('Unlock vault')}</form>
 ${btn('remove', 'Remove local vault', '', 'text')}`
     : `<p>Your personal address book.<br>Encrypted, offline, and yours alone.</p>
 <div class="stack">${btn('create', 'Create local vault', 'plus', 'primary')}${btn('connect', 'Connect Dropbox', 'dropbox', 'secondary')}${btn('restore', 'Restore backup', 'archive-restore', 'secondary')}</div>
 <div class="preview"><button data-a="demo">Preview with sample contacts ${icon('arrow-right')}</button></div>`
 }
 </div></div>${updatePanel()}</div></div>`
  if (sessionStorage.getItem('signedOut')) {
    sessionStorage.removeItem('signedOut')
    notify('Signed out remotely. Enter your vault password.')
  }
  if (locked) {
    const form = $('#unlock')
    async function attempt(useDevice) {
      const buttons = form.querySelectorAll('button')
      buttons.forEach((b) => (b.disabled = true))
      try {
        const force = !!form.force?.checked
        if (force && useDevice)
          throw Error('Enter your vault password to sign out other devices.')
        await login(
          useDevice ? null : form.password.value,
          !!form.device?.checked,
          force,
        )
      } catch (err) {
        if (useDevice && err.name === 'NotAllowedError')
          notify(
            'Passkey prompt cancelled or blocked. Tap Unlock with biometrics to retry or use your password.',
          )
        else fail(err)
        buttons.forEach((b) => (b.disabled = false))
        if (form.force?.checked && disk.device)
          form.querySelector('[data-a=device]').disabled = true
      }
    }
    if (disk.device) {
      const button = form.querySelector('[data-a=device]')
      button.onclick = () => attempt(true)
      if (form.force)
        form.force.onchange = () => (button.disabled = form.force.checked)
      if (
        canRemember &&
        !document.hidden &&
        !sessionStorage.getItem('manualLock') &&
        !location.search
      )
        attempt(true)
    }
    $('#unlock').onsubmit = async (e) => {
      e.preventDefault()
      await attempt(false)
    }
  }
  sessionStorage.removeItem('manualLock')
}
async function install(header, k, s, enrollment = null) {
  const next = {
    header,
    linked: !!s.account,
    revision: uid(),
    packet: await seal(k, header.id, s),
  }
  await commit(undefined, next)
  disk = next
  key = k
  state = s
  navigator.storage?.persist?.().catch(() => {})
  start()
  if (enrollment) enrollmentDialog(enrollment)
}
function save(change, metadata = {}) {
  const signal = controller.signal
  const task = queue.then(async () => {
    signal.throwIfAborted()
    const s = structuredClone(state)
    change(s)
    if (!demo) {
      const next = {
        device: disk.device,
        ...metadata,
        linked: !!s.account,
        header: disk.header,
        revision: uid(),
        packet: await seal(key, disk.header.id, s),
      }
      signal.throwIfAborted()
      await commit(disk, next)
      disk = next
    }
    state = s
  })
  queue = task.catch(() => {})
  return task
}
function clearSession() {
  showSyncBar()
  controller.abort()
  close()
  root.replaceChildren()
  clearTimeout(timer)
  clearTimeout(syncTimer)
  state = key = access = authResult = null
}
window.addEventListener('pagehide', clearSession)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.replace(callback)
})
function lock() {
  sessionStorage.setItem('manualLock', '1')
  clearSession()
  location.replace(callback)
}
function activity() {
  if (!state || demo) return
  if (Date.now() - lastActivity >= 900000) return lock()
  lastActivity = Date.now()
  clearTimeout(timer)
  timer = setTimeout(lock, 900000)
}
for (const name of ['keydown', 'pointerdown', 'wheel', 'touchstart'])
  document.addEventListener(name, activity, { passive: true, capture: true })
function start() {
  lastActivity = Date.now()
  activity()
  close()
  shell()
  if (authResult) finishConnect().catch(fail)
  else if (state.account && !state.auth?.refresh && !access) {
    problem = 'Reconnect Dropbox in Settings to resume sync.'
    side()
    notify(problem)
  } else schedule()
}
function preview() {
  demo = true
  state = empty()
  const names = [
    'Amelia Chen',
    'Ben Carter',
    'Daniel Kim',
    'Elena García',
    'Finn Murphy',
    'Grace Wilson',
    'Hannah Lee',
    'Isaac Green',
    'Jasmine Patel',
    'Leo Martin',
    'Maya Taylor',
    'Noah Brooks',
    'Olivia Reed',
    'Ruby Walker',
    'Sofia Rossi',
    'Theo Rivera',
    'Zoe Adams',
  ]
  const today = new Date()
  const sampleBirthday = (days, age) => {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + days,
    )
    const leapDay = date.getMonth() === 1 && date.getDate() === 29
    const year = age && !leapDay ? date.getFullYear() - age : '-'
    return `${year}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }
  state.contacts = names.map((name, i) => ({
    ...blank(),
    name,
    birthday: sampleBirthday([0, 1, 7, 24][i] ?? i * 19, [57, 34, 42][i]),
    org: i % 2 ? 'North Studio' : 'Studio Bloom',
    title: i % 2 ? 'Architect' : 'Designer',
    groups: ['friends', 'work', 'family'][i % 3],
    phones: [
      { label: 'mobile', id: uid(), value: `+1 (415) 555-01${String(i + 10)}` },
    ],
    emails: [
      {
        label: 'home',
        id: uid(),
        value: name.toLowerCase().replace(' ', '.') + '@example.com',
      },
    ],
    addresses: [
      {
        label: 'home',
        id: uid(),
        value: `${120 + i} Oak Street, San Francisco, CA`,
      },
    ],
  }))
  start()
}
function shell() {
  const action =
    !group && filter === 'Trash'
      ? btn('empty-trash', 'Empty Trash', '', 'danger')
      : tool('new', 'New contact', 'plus')
  root.innerHTML = `<div class="workspace"><aside></aside><div class="middle"><div class="bar">${tool('menu', 'Show sidebar', 'menu', 'mobile')}<h2></h2>${action}</div><label class="search">${icon('search')}<input type="search" aria-label="Search contacts" placeholder="Search" value="${esc(search)}"><output aria-live="polite" hidden></output></label><div id="list"></div></div><article></article></div>`
  $('.search input').oninput = (e) => {
    search = e.target.value
    render()
  }
  render()
}
function matches(c, f, isGroup) {
  if (isGroup)
    return (
      !c.deleted &&
      split(c.groups).some((name) => groupKey(name) === groupKey(f))
    )
  if (f === 'Trash') return c.deleted
  if (c.deleted && f !== 'Conflicts') return false
  return f === 'All Contacts' || (f === 'Conflicts' && state.conflicts[c.id])
}
function side(dates = birthdays(state.contacts)) {
  const upcoming = [...dates.values()].filter((b) => b.upcoming).length
  const row = (f, i, isGroup = false) =>
    `<button data-a="${isGroup ? 'group' : 'filter'}" data-value="${esc(f)}" class="${filter === f && group === isGroup ? 'active' : ''}">${icon(i)}<span>${esc(f)}</span><small>${state.contacts.filter((c) => matches(c, f, isGroup)).length}</small></button>`
  $('aside').innerHTML =
    `<header><img src="icon.svg" alt="">Contacts${tool('menu', 'Close sidebar', 'x', 'mobile')}</header>
 <nav>${row('All Contacts', 'users-round')}
 <button data-a="filter" data-value="Birthdays" class="${!group && filter === 'Birthdays' ? 'active' : ''}">${icon('cake')}<span>Birthdays</span><small class="${upcoming ? 'badge' : ''}" title="Within one month">${upcoming}</small></button>
 ${row('Trash', 'trash-2')}${count(state.conflicts) ? row('Conflicts', 'circle-alert') : ''}
 <h4>Groups</h4>${
   groupNames(state.contacts)
     .map((f) => row(f, 'folder-open', true))
     .join('') || '<p>Add a group when editing a contact.</p>'
 }</nav>
 <div class="bottom">${btn('settings', 'Settings', 'settings')}</div>`
  refreshStatus()
}
function avatar(c, big = false) {
  const parts = c.name.trim().split(/\s+/)
  const initials =
    Array.from(parts[0])[0] +
    (parts.length > 1 ? Array.from(parts.at(-1))[0] : '')
  const photo = state.photos[c.photo]
  return `<span class="avatar tone${c.name.charCodeAt(0) % 6} ${big ? 'big' : ''}">${photo ? `<img alt="" src="${esc(photo)}">` : esc(initials.toUpperCase())}</span>`
}
function render() {
  const dates = birthdays(state.contacts)
  const byBirthday = !group && filter === 'Birthdays'
  side(dates)
  const trash = !group && filter === 'Trash'
  if (trash) {
    const empty = !state.contacts.some((c) => c.deleted)
    $('[data-a=empty-trash]').hidden = empty
    if (empty) $('.workspace').classList.remove('show')
  }
  const query = search.trim()
  // Search covers all active contacts, except inside Trash.
  const global = query && !trash
  const listed = byBirthday && !global
  $('.middle h2').textContent = global ? 'All Contacts' : filter
  const contacts = searchContacts(
    state.contacts
      .filter((c) =>
        global
          ? !c.deleted
          : byBirthday
            ? dates.has(c.id)
            : matches(c, filter, group),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
    search,
  )
  if (listed)
    contacts.sort((a, b) => dates.get(a.id).date - dates.get(b.id).date)
  const found = $('.search output')
  found.hidden = !query
  found.title = `${contacts.length} found`
  found.innerHTML = query
    ? `${contacts.length}<span class="sr"> found</span>`
    : ''
  if (!contacts.some((c) => selected === c.id)) selected = contacts[0]?.id
  let letter = ''
  $('#list').innerHTML =
    contacts
      .map((c) => {
        const birthday = listed && dates.get(c.id)
        const first = birthday
            ? birthday.upcoming
              ? 'Within one month'
              : 'Later'
            : c.name[0].toUpperCase(),
          head =
            first === letter || (!birthday && search.trim())
              ? ''
              : `<h5>${esc(first)}</h5>`
        letter = first
        const subtitle = profession(c)
        const name = `<span>${esc(c.name)}${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>`
        if (birthday) {
          const age =
            birthday.age === null
              ? ''
              : `<strong class="birthdayAge" title="Turns ${birthday.age}" aria-label="Turns ${birthday.age}">${birthday.age}</strong>`
          return (
            head +
            `<button data-a="select" data-value="${c.id}" class="${selected === c.id ? 'chosen' : ''}"><time class="${birthday.upcoming ? 'soon' : ''}" title="${birthday.date.toDateString()}">${birthday.label}</time>${name}${age}</button>`
          )
        }
        return (
          head +
          `<button data-a="select" data-value="${c.id}" class="${selected === c.id ? 'chosen' : ''}">${avatar(c)}${name}${state.conflicts[c.id] ? icon('circle-alert') : ''}</button>`
        )
      })
      .join('') ||
    `<div class="empty"><p>${query ? 'No results' : trash ? 'Trash is empty' : byBirthday ? 'No birthdays saved' : 'No contacts'}</p>${trash ? '' : btn('import', 'Import contacts', '', 'text')}</div>`
  detail()
}
const phoneHint = 'No country code. Check this number before calling.'
function phoneText({ display, review }) {
  return review
    ? `<mark class="phoneReview" title="${phoneHint}">${esc(display)}</mark>`
    : esc(display)
}
function profession(c) {
  return [c.title?.trim(), c.org?.trim()].filter(Boolean).join(' · ')
}
function detail() {
  const c = current()
  const back = tool('back', 'Back', 'chevron-left', 'mobile')
  if (!c) {
    if (!group && filter === 'Trash') {
      $('article').innerHTML =
        `${back}<div class="empty">${search ? 'No contact selected' : 'Trash is empty'}</div>`
      return
    }
    $('article').innerHTML =
      `${back}<div class="empty"><img src="book.svg" alt=""><h2>${state.contacts.length ? 'No contact selected' : 'Your contacts start here'}</h2>${btn('new', 'New contact', 'plus', 'primary')}${btn('import', 'Import contacts', 'import', 'text')}</div>`
    return
  }
  const phone = c.phones.length ? phoneDetails(c.phones[0].value).clean : '',
    email = c.emails[0]?.value
  const telegramLink = (content) =>
    `<a href="https://t.me/${encodeURIComponent(c.telegram)}" target="_blank" rel="noopener noreferrer">${content}</a>`
  const link = (url, i, name) =>
    url
      ? `<a href="${esc(url)}">${icon(i)}${name}</a>`
      : `<span>${icon(i)}${name}</span>`
  const tel = (s) => s?.replace(/[^+\d*#,;]/g, '')
  const info = (label, value, f) => {
    let content = esc(value),
      whatsapp = ''
    if (f === 'phones') {
      const number = phoneDetails(value)
      value = number.clean
      content = `<a href="tel:${esc(tel(value))}">${phoneText(number)}</a>`
      // Only full international numbers: wa.me needs the country code.
      if (/^\+\d{7,15}$/.test(value))
        whatsapp = `<a class="tool whatsapp" href="https://wa.me/${value.slice(1)}" target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label="WhatsApp ${esc(number.display)}">${icon('whatsapp')}</a>`
    }
    if (f === 'emails')
      content = `<a href="mailto:${encodeURIComponent(value)}">${content}</a>`
    if (f === 'telegram') content = telegramLink(content)
    return `<div class="info"><div><small>${esc(label)}</small>${content}</div><div class="actions">${whatsapp}${tool('copy', 'Copy', 'copy', '', value)}</div></div>`
  }
  $('article').innerHTML =
    `<div class="bar">${back}<div></div>${c.deleted ? btn('trash', 'Restore', 'rotate-ccw', 'text') : btn('edit', 'Edit', '', 'text')}</div>
 <div class="profile">${avatar(c, true)}<h1>${esc(c.name)}</h1><p>${esc(profession(c))}</p>
 ${state.conflicts[c.id] ? btn('resolve', 'Review sync conflict', 'circle-alert', 'primary') : ''}
 <div class="quick">${link(phone && 'sms:' + tel(phone), 'message-circle', 'Message')}${link(phone && 'tel:' + tel(phone), 'phone', 'Call')}${link(email && 'mailto:' + encodeURIComponent(email), 'mail', 'Email')}${c.telegram ? telegramLink(icon('send') + 'Telegram') : ''}${btn('share', 'Share', 'share')}</div>
 <div class="card">${Object.keys(lists)
   .flatMap((f) => c[f].map((x) => info(x.label, x.value, f)))
   .join(
     '',
   )}${c.telegram ? info(fields.telegram, '@' + c.telegram, 'telegram') : ''}</div>
 <div class="card">${['aliases', 'birthday', 'groups', 'notes']
   .filter((f) => c[f])
   .map((f) => info(fields[f], c[f]))
   .join('')}</div>
 ${c.deleted ? btn('purge', 'Delete permanently', 'trash-2', 'danger') : btn('trash', 'Move to Trash', 'trash-2', 'danger')}</div>`
}
function confirmPurge(contact) {
  const contacts = contact ? [contact] : state.contacts.filter((c) => c.deleted)
  if (!contacts.length) return
  const target = contact
    ? contact.name
    : `all ${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} in Trash`
  dialog(
    `Permanently delete ${target}?`,
    `<p>This removes ${contact ? 'this contact' : 'everything in Trash, including contacts hidden by search'} and unshared photos from this device and synced devices. This cannot be undone.</p>
    <footer>${btn('close', 'Cancel')}<button type="submit" class="destructive">${contact ? 'Delete permanently' : 'Empty Trash'}</button></footer>`,
    async () => {
      if (syncing) throw Error('Wait for sync to finish.')
      await save((s) => {
        if (
          !contact &&
          s.contacts.filter((c) => c.deleted).length !== contacts.length
        )
          throw Error('Trash changed. Review it and try again.')
        purgeTrash(s, contacts)
      })
      close()
      $('.workspace').classList.remove('show')
      if (!contact) search = $('.search input').value = ''
      render()
      syncAfterSave(0)
      notify(contact ? 'Contact permanently deleted.' : 'Trash emptied.')
    },
  )
}
async function toggleTrash(previous) {
  await save((s) => {
    if (
      !same(
        s.contacts.find((x) => x.id === previous.id),
        previous,
      )
    )
      throw Error('Contact changed. Try again.')
    edited(s, { ...previous, deleted: !previous.deleted })
  })
  close()
  $('.workspace').classList.remove('show')
  render()
  syncAfterSave()
}
function itemRow(
  f,
  x = { id: uid(), label: f === 'phones' ? 'mobile' : 'home', value: '' },
) {
  const number = f === 'phones' ? phoneDetails(x.value) : null
  const warning = number?.review
    ? `class="phoneReview" title="${phoneHint}"`
    : ''
  return `<div class="item" data-id="${x.id}"><input aria-label="${lists[f]} label" value="${esc(x.label)}"><input aria-label="${lists[f]}" placeholder="${lists[f]}" type="${f === 'phones' ? 'tel' : f === 'emails' ? 'email' : 'text'}" value="${esc(number?.display ?? x.value)}" ${warning}>${tool('minus', 'Remove', 'x')}</div>`
}
function edit(c) {
  const phoneEdits = new Map()
  dialog(
    c.name ? 'Edit contact' : 'New contact',
    `
 ${input('Full name', 'name', c.name, 'text', 'required autofocus')}
 ${input('Aliases', 'aliases', c.aliases, 'text', 'placeholder="Ben, Беня"')}
 <div class="pair">${input('Company', 'org', c.org)}${c.title?.trim() ? input('Job title', 'title', c.title) : ''}</div>
 ${input('Telegram', 'telegram', c.telegram ? '@' + c.telegram : '', 'text', 'placeholder="@username" autocapitalize="none" spellcheck="false"')}
 ${Object.keys(lists)
   .map(
     (f) =>
       `<fieldset id="${f}"><legend>${lists[f]}</legend>${c[f].length ? c[f].map((x) => itemRow(f, x)).join('') : itemRow(f)}${btn('add', 'Add ' + lists[f].toLowerCase(), 'plus', 'text', f)}</fieldset>`,
   )
   .join('')}
 ${input('Birthday', 'birthday', c.birthday, 'text', 'placeholder="YYYY-MM-DD or MM-DD"')}
 <div class="groupPicker">
   <label for="groupName">Groups</label>
   <div class="groupBox">
     <div class="groupChips"></div>
     <input id="groupName" role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="groupOptions" placeholder="Add group…" enterkeyhint="done">
   </div>
   <div id="groupOptions" role="listbox" aria-label="Group suggestions" hidden></div>
 </div>
 <label>Notes<textarea name="notes">${esc(c.notes)}</textarea></label>
 ${input('Photo', 'image', '', 'file', 'accept="image/jpeg,image/png"')}${c.photo ? '<label class="check"><input type="checkbox" name="clear">Remove photo</label>' : ''}
 ${actions('Save')}`,
    async (data) => {
      const next = { ...c }
      for (const f in fields) if (data.has(f)) next[f] = data.get(f).trim()
      next.groups = readGroups()
      next.telegram = telegramUsername(next.telegram)
      if (!next.telegram && !Object.hasOwn(c, 'telegram')) delete next.telegram
      if (!next.name) throw Error('Enter a name.')
      for (const f in lists)
        next[f] = [...modal.querySelectorAll('#' + f + ' .item')]
          .map((row) => ({
            id: row.dataset.id,
            label: row.children[0].value.trim() || 'other',
            value: row.children[1].value.trim(),
          }))
          .filter((x) => x.value)
      next.phones = updatedPhones(c.phones, next.phones, phoneEdits)
      if (data.has('clear')) delete next.photo
      const file = data.get('image')
      let image
      if (file.size) {
        if (!['image/jpeg', 'image/png'].includes(file.type))
          throw Error('Choose a JPEG or PNG.')
        const bitmap = await createImageBitmap(file)
        const canvas = document.createElement('canvas'),
          scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height))
        canvas.width = bitmap.width * scale
        canvas.height = bitmap.height * scale
        canvas
          .getContext('2d')
          .drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        image = canvas.toDataURL('image/jpeg', 0.88)
        next.photo = uid()
      }
      await save((s) => {
        if (
          c.name &&
          !same(
            s.contacts.find((x) => x.id === c.id),
            c,
          )
        )
          throw Error('This contact changed. Reopen it before editing.')
        if (image) s.photos[next.photo] = image
        edited(s, next)
      })
      if (!group || !matches(next, filter, true)) {
        filter = 'All Contacts'
        group = false
      }
      search = ''
      selected = next.id
      close()
      shell()
      showDetail()
      syncAfterSave()
    },
  )
  const readGroups = groupPicker(
    modal.querySelector('.groupPicker'),
    groupNames(state.contacts),
    c.groups,
  )
  let lastEdit = 0
  const phones = modal.querySelector('#phones')
  phones.addEventListener('focusout', ({ target }) => {
    if (target.type === 'tel') target.value = phoneDetails(target.value).display
  })
  phones.addEventListener('input', (event) => {
    const row = event.target.closest('.item')
    if (!row) return
    if (event.target.type === 'tel') {
      const { review } = phoneDetails(event.target.value)
      event.target.classList.toggle('phoneReview', review)
      event.target.title = review ? phoneHint : ''
    }
    lastEdit = Math.max(lastEdit + 1, Date.now())
    phoneEdits.set(row.dataset.id, lastEdit)
  })
}
function importForm(text = '') {
  dialog(
    'Import contacts',
    `<p>Paste one or more vCard 3.0 records, or CSV with a header row. Parsing stays on this device.</p>
 <div class="pair">${btn('example', 'Insert example', '', 'text')}${btn('file', 'Choose file', 'file-up', 'text')}</div>
 <input hidden type="file" id="source" accept=".vcf,.vcard,.csv,.txt">
 <label>Contact data<textarea name="source" class="paste" required autofocus placeholder="${esc(example)}">${esc(text)}</textarea></label>
 <small>CSV header: name,aliases,phone,email,org,title,telegram,birthday,groups,notes</small>
 ${actions('Parse')}`,
    (data) => reviewImport(data.get('source')),
  )
  $('#source').onchange = async (e) => {
    const file = e.target.files[0]
    if (file) modal.querySelector('textarea').value = await file.text()
  }
}
const describeItem = (field, item) =>
  `${esc(item.label)}: ${field === 'phones' ? phoneText(phoneDetails(item.value)) : esc(item.value)}`
const describeHTML = (c) =>
  [
    esc(c.name),
    esc(c.aliases),
    esc(c.org),
    esc(c.title),
    c.telegram && '@' + esc(c.telegram),
    ...Object.keys(lists).flatMap((f) => c[f].map((x) => describeItem(f, x))),
    esc(c.birthday),
    esc(c.groups),
    esc(c.notes),
    c.deleted ? 'In Trash' : '',
  ]
    .filter(Boolean)
    .join('\n')
function reviewImport(text) {
  const { records, warnings } = parse(text)
  const seen = new Map()
  function index(c) {
    for (const k of identifiers(c)) {
      if (!seen.has(k)) seen.set(k, [])
      seen.get(k).push(c)
    }
  }
  state.contacts.forEach(index)
  const photos = new Map(
    Object.entries(state.photos).map(([id, data]) => [data, id]),
  )
  const totals = { new: 0, possible: 0, exact: 0, invalid: 0 }
  for (const row of records) {
    const c = row.contact
    if (!c) {
      totals.invalid++
      continue
    }
    if (c.image) {
      if (!photos.has(c.image)) photos.set(c.image, uid())
      c.photo = photos.get(c.image)
      delete c.image
    }
    row.status = 'new'
    for (const other of new Set(
      identifiers(c).flatMap((k) => seen.get(k) || []),
    )) {
      const match = duplicate(c, other)
      if (match) {
        row.status = match
        row.other = other
      }
      if (match === 'exact') break
    }
    totals[row.status]++
    index(c)
  }
  review = text
  dialog(
    'Review import',
    `<p>${records.length} records · ${totals.new} new · ${totals.possible} possible duplicates · ${totals.exact} exact duplicates · ${totals.invalid} invalid</p>
 ${warnings.length ? `<p>Unsupported: ${esc(warnings.join(', '))}</p>` : ''}
 <small>Exact matches are skipped. Select a possible duplicate to keep both.</small>
 <div class="review">${records
   .map(({ contact: c, status, other, error }, i) =>
     error
       ? `<p>Record ${i + 1}: ${esc(error)}</p>`
       : `<div><label class="check"><input name="pick" type="checkbox" value="${i}" ${status === 'exact' ? 'disabled' : status === 'new' ? 'checked' : ''}>${esc(c.name)} · ${status}</label>
 <div class="compare"><div>${describeHTML(c)}</div>${status === 'possible' ? `<div>Existing:\n${describeHTML(other)}</div>` : ''}</div></div>`,
   )
   .join('')}</div>
 <footer>${btn('previous', 'Back')}${submit('Save to Contacts')}</footer>`,
    async (data) => {
      const picks = data.getAll('pick').map((i) => records[i].contact)
      const images = new Map([...photos].map(([image, id]) => [id, image]))
      await save((s) => {
        for (const c of picks) {
          if (c.photo) s.photos[c.photo] = images.get(c.photo)
          edited(s, c)
        }
      })
      filter = 'All Contacts'
      group = false
      search = ''
      selected = picks[0]?.id
      close()
      shell()
      if (picks.length) syncAfterSave()
      notify(
        `${picks.length} saved · ${records.length - picks.length - totals.invalid} skipped · ${totals.invalid} invalid`,
      )
    },
    true,
  )
}
function download(file) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function vcFile(contacts) {
  return new File(
    contacts.map((c) => vcard(c, state.photos)),
    contacts.length === 1 ? 'contact.vcf' : 'contacts.vcf',
    { type: 'text/vcard' },
  )
}
const localTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
})
function timestamp(value, fallback = 'Never') {
  return value
    ? `<time datetime="${new Date(value).toISOString()}">${localTime.format(value)}</time>`
    : fallback
}
function refreshStatus() {
  const database = $('#databaseStatus')
  if (!state || !database) return
  const pending = count(state.pending)
  const { phase, done, total } = progress || {}
  const label = total ? `${phase} ${done} / ${total}` : phase
  const active = state.contacts.filter((c) => !c.deleted).length
  database.innerHTML = `<dt>Contacts</dt><dd>${active}</dd>
    <dt>Last updated</dt><dd>${timestamp(state.contactsUpdatedAt, state.contacts.length ? 'Not recorded' : 'Never')}</dd>
    <dt>Last synced</dt><dd>${timestamp(state.last)}</dd>`
  const panel = $('#syncStatus')
  if (!panel) return
  $('#syncSummary').textContent = problem
    ? 'Needs attention'
    : syncing
      ? 'Syncing…'
      : 'Dropbox connected'
  panel.innerHTML = `${
    syncing
      ? `<strong>${esc(label)}${total ? ` · ${Math.floor((done / total) * 100)}%` : '…'}</strong>
    <progress aria-label="${esc(phase)}" ${total ? `max="${total}" value="${done}"` : ''}></progress>`
      : ''
  }
    ${problem ? `<p>${esc(problem)}</p>` : ''}
    <div>${pending} pending · ${count(state.conflicts)} conflicts</div>`
  for (const button of modal.querySelectorAll('#dropboxActions button'))
    button.disabled = syncing
}
function settings() {
  const linked = !!state.account
  dialog(
    'Settings',
    `<div class="preferences">
 <h3>${icon('database')}Database <small>${demo ? 'Preview · Changes temporary' : 'On this device'}</small></h3>
 <dl id="databaseStatus"></dl>
 ${
   !demo
     ? `<h3>${icon('dropbox')}Dropbox <small id="syncSummary">${linked ? '' : 'Not connected'}</small></h3>
 ${linked ? '<div id="syncStatus" role="status"></div>' : '<p>Optional. Your vault works offline indefinitely.</p>'}
 <div id="dropboxActions" class="settingsActions">
 ${linked && (access || state.auth?.refresh) ? btn('sync', 'Sync now', 'refresh-cw', 'primary') : ''}
 ${btn('connect', linked ? 'Reconnect Dropbox' : 'Connect Dropbox', '', 'secondary')}
 ${linked ? btn('disconnect', 'Disconnect Dropbox', '', 'text') + btn('revoke', 'Revoke Dropbox access', '', 'text') : ''}</div>`
     : ''
 }
 <h3>${icon('import')}Import &amp; export</h3>
 <p>VCF and CSV exports are unencrypted and exclude Trash. CSV excludes photos.</p>
 <div class="settingsActions">
 ${btn('import', 'Import contacts', 'import', 'secondary')}
 ${btn('copy-vcf', 'Copy all VCF', 'copy', 'secondary')}
 ${btn('vcard', 'Export vCard', 'download', 'secondary')}
 ${btn('csv', 'Export CSV', 'download', 'secondary')}
 ${!demo ? btn('backup', 'Download encrypted backup', 'shield-check', 'secondary') : ''}
 ${!demo ? btn('restore', 'Restore encrypted backup', 'archive-restore', 'secondary') : ''}
 </div><small id="copyResult" role="status"></small>
 <h3>${icon('laptop')}Application</h3>${updatePanel()}
 <h3>${icon('lock-keyhole')}Security</h3>
 ${!demo ? deviceStatus() : ''}
 ${!demo ? '<p>Locks after 15 minutes of inactivity. Passwords cannot be recovered.</p>' : ''}
 <div class="settingsActions">${btn('lock', demo ? 'Exit preview' : 'Lock vault', demo ? 'x' : 'lock-keyhole', 'secondary')}
 ${!demo && canRemember && !disk.device ? btn('remember', 'Remember this device', '', 'secondary') : ''}
 ${!demo && disk.device ? btn('logout', 'Log out and forget device', '', 'secondary') : ''}
 ${linked ? btn('force', 'Force logout other devices', '', 'secondary') : ''}
 ${!demo ? btn('remove', 'Remove local vault', '', 'danger') : ''}</div>
 </div>`,
  )
  refreshStatus()
}
const connecting =
  '<span class="connecting" role="status">Connecting to Dropbox…</span>'
function connect() {
  dialog(
    'Connect Dropbox',
    `<p>Sign in with Dropbox to sync your encrypted contacts. ${disk ? 'Your vault will be linked only if it matches.' : 'Connect to an existing vault, or create one in an empty app folder.'}</p>
 <label class="check"><input type="checkbox" name="remember">Stay connected on this device</label><small>When selected, the refresh token is encrypted in your local vault.</small>${actions('Continue to Dropbox')}`,
    async (data) => {
      const button = modal.querySelector('[type=submit]')
      button.innerHTML = connecting
      try {
        await authorize(data.has('remember'))
      } catch (e) {
        button.textContent = 'Continue to Dropbox'
        throw e
      }
    },
  )
}
async function finishConnect() {
  const result = authResult
  authResult = null
  const box = api(result.access, controller.signal)
  const account = await box.account(),
    header = await box.header()
  if (state?.account && state.account !== account)
    throw Error('Dropbox account mismatch.')
  if (disk && header && !same(header, disk.header))
    throw Error('This Dropbox contains a different vault.')
  if (disk && !header && state.account)
    throw Error('Remote vault missing. Sync stopped.')
  const bind = { account, auth: result.auth }
  if (!disk) {
    passwordDialog(
      header ? 'Unlock Dropbox vault' : 'Create Dropbox vault',
      !header,
      async (password, remember) => {
        const vault = header
          ? { header, key: await unlock(password, header) }
          : await create(password)
        const enrollment = remember
          ? await prepareEnrollment(password, vault.header)
          : null
        if (!header) await box.put('/vault.json', vault.header)
        bind.generation = await checkpoint(box, vault.key, vault.header)
        access = result.access
        await install(
          vault.header,
          vault.key,
          { ...empty(), ...bind },
          enrollment,
        )
      },
    )
  } else {
    if (!header) await box.put('/vault.json', disk.header)
    bind.generation = await checkpoint(box, key, disk.header)
    const changed = bind.generation !== (state.generation ?? null)
    if (changed && !passwordVerified) return forgetAndLock(true)
    await save((s) => Object.assign(s, bind), changed ? { device: null } : {})
    access = result.access
    problem = ''
    side()
    schedule()
  }
}
const syncBar = $('#syncBar')
let fadeTimer
function showSyncBar(phase = '') {
  clearTimeout(fadeTimer)
  syncBar.hidden = !phase
  syncBar.dataset.phase = phase
  syncBar.disabled = phase !== 'error'
  syncBar.title =
    {
      pending: 'Syncing contacts with Dropbox',
      success: 'Contacts synced',
      error: 'Sync needs attention. Open Settings',
    }[phase] || ''
  syncBar.setAttribute('aria-label', syncBar.title)
  if (phase === 'success') fadeTimer = setTimeout(() => showSyncBar(), 1500)
}
function syncAfterSave(delay) {
  if (!state.account) return
  showSyncBar(access || state.auth?.refresh ? 'pending' : 'error')
  schedule(delay)
}
function schedule(delay = 600) {
  if (!state?.account || (!access && !state.auth?.refresh)) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => sync(), delay)
}
async function sync(manual = false, checkOnly = false) {
  if (syncing || !state?.account) return
  syncing = true
  if (!checkOnly) {
    clearTimeout(syncTimer)
    if (
      !state.last ||
      count(state.pending) ||
      syncBar.dataset.phase === 'error'
    )
      showSyncBar('pending')
    progress = { phase: 'Connecting' }
    problem = ''
    side()
  }
  try {
    if (!navigator.onLine) throw Error('Offline. Changes are saved locally.')
    const run = async () => {
      access ??= await refresh(state.auth)
      const box = api(access, controller.signal)
      const generation = await checkpoint(box, key, disk.header)
      if (generation !== (state.generation ?? null)) {
        await forgetAndLock(true)
        return
      }
      if (checkOnly) return
      await synchronize(
        box,
        key,
        disk.header,
        () => state,
        save,
        (update) => {
          progress = update
          refreshStatus()
        },
      )
    }
    await navigator.locks.request('contacts:' + disk.header.id, async () => {
      if (!checkOnly && (await load())?.revision !== disk.revision)
        throw Error('Vault changed in another tab. Reload to sync.')
      try {
        await run()
      } catch (e) {
        if (e.status !== 401 || !state?.auth?.refresh) throw e
        access = null
        await run()
      }
    })
    if (!state) return
    if (checkOnly) {
      if (count(state.pending)) schedule()
      return
    }
    if (Object.keys(state.pending).some((id) => !state.conflicts[id])) {
      schedule()
    } else if (count(state.pending) || count(state.conflicts)) {
      showSyncBar('error')
    } else if (syncBar.dataset.phase === 'pending') {
      showSyncBar('success')
    } else if (manual && !modal.open) notify('Sync complete')
  } catch (e) {
    if (!state) return
    showSyncBar('error')
    problem = e.message
    notify(problem)
    if (e instanceof TypeError || e.status >= 500) schedule(30000)
  } finally {
    syncing = false
    progress = null
    if (state && (!checkOnly || problem)) render()
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (state && !demo && Date.now() - lastActivity >= 900000) lock()
    else schedule()
  }
})
window.addEventListener('online', () => schedule())
setInterval(() => {
  if (
    !document.hidden &&
    navigator.onLine &&
    !syncing &&
    state?.account &&
    (access || state.auth?.refresh) &&
    state.last &&
    !problem &&
    !count(state.pending)
  )
    sync(false, true)
}, 120000)
function passwordDialog(title, fresh, handler) {
  dialog(
    title,
    `<p>${fresh ? 'Keep your password safe. There is no password recovery. Without it, you cannot open your vault or backups.' : 'Enter the password for this vault.'}</p>
 ${input('Vault password', 'password', '', 'password', `required autofocus autocomplete="${fresh ? 'new' : 'current'}-password" ${fresh ? 'minlength="10" placeholder="At least 10 characters"' : ''}`)}
 ${fresh ? input('Confirm password', 'confirm', '', 'password', 'required autocomplete="new-password"') : ''}
 ${!disk ? rememberOption : ''}
 ${actions(fresh ? 'Create vault' : 'Unlock vault')}`,
    (data) => {
      if (fresh && data.get('password') !== data.get('confirm'))
        throw Error('Passwords do not match.')
      return handler(data.get('password'), data.has('device'))
    },
  )
}
function restoreDialog() {
  dialog(
    'Restore backup',
    `${input('Encrypted backup', 'file', '', 'file', 'accept=".json,.vault,application/json" required')}${input('Backup password', 'password', '', 'password', 'required')}${!disk ? rememberOption : ''}${actions('Preview backup')}`,
    async (data) => {
      const { header, packet } = JSON.parse(await data.get('file').text())
      const k = await unlock(data.get('password'), header)
      const restored = validateBackup(
        await open(k, header.id + ':backup', packet),
      )
      const active = restored.contacts.filter((c) => !c.deleted).length
      const snapshot = state?.contacts
      const summary = `<p>${active} contacts · ${restored.contacts.length - active} in Trash · ${count(restored.conflicts)} conflicts</p>`
      if (!disk) {
        const enrollment = data.has('device')
          ? await prepareEnrollment(data.get('password'), header)
          : null
        return dialog(
          'Restore backup',
          summary + actions('Restore'),
          async () => {
            const s = { ...empty(), ...restored, contactsUpdatedAt: Date.now() }
            for (const c of s.contacts) s.pending[c.id] = true
            await install(header, k, s, enrollment)
          },
        )
      }
      const ids = new Set(snapshot.map((c) => c.id))
      const added = restored.contacts.filter((c) => !ids.has(c.id)).length
      dialog(
        'Restore encrypted backup',
        `${summary}
        <p>Your current password and Dropbox connection stay in use. Changes will sync to connected devices.</p>
        <label class="check"><input type="radio" name="mode" value="merge" checked>Merge: add ${added} records with new IDs. Keep existing versions.</label>
        <label class="check"><input type="radio" name="mode" value="replace">Replace: use backup versions and move other contacts to Trash.</label>
        ${actions('Restore contacts')}`,
        async (choice) => {
          if (syncing) throw Error('Wait for sync to finish.')
          await save((s) => {
            if (!same(snapshot, s.contacts))
              throw Error('Contacts changed. Preview the backup again.')
            restoreContacts(s, restored, choice.get('mode') === 'replace')
          })
          close()
          filter = 'All Contacts'
          group = false
          search = ''
          shell()
          syncAfterSave()
          notify('Backup restored.')
        },
      )
    },
  )
}
function resolve(c) {
  const id = c.id,
    remote = state.conflicts[id],
    base = state.base[id]?.value
  const { result, conflicts } = merge(base, c, remote.value)
  const show = (v, path) =>
    v == null
      ? 'Removed'
      : typeof v === 'object'
        ? v.name
          ? describeHTML(v)
          : describeItem(path.split(':')[0], v)
        : esc(v)
  dialog(
    'Review conflict',
    `<h3>Merged preview</h3><div class="compare">${describeHTML(result)}</div>
 ${conflicts
   .map(
     (
       { path, b, l, r },
       i,
     ) => `<fieldset><legend>${esc(path.split(':')[0])}</legend>
 <p>Original: ${show(b, path)}</p>
 <div class="compare"><div>This device:\n${show(l, path)}</div><div>Dropbox:\n${show(r, path)}</div></div>
 <select name="${i}" aria-label="Resolution" required><option value="">Choose…</option><option value="l">${l?.deleted ? 'Confirm deletion' : r?.deleted ? 'Restore this device' : 'This device'}</option><option value="r">${r?.deleted ? 'Confirm deletion' : l?.deleted ? 'Restore Dropbox' : 'Dropbox'}</option>
 ${path.includes(':') && l && r ? '<option value="both">Keep both</option>' : ''}
 ${(typeof l === 'string' && path !== 'photo') || path.includes(':') ? '<option value="manual">Manual value</option>' : ''}</select>
 ${input('Manual value', 'edit' + i)}</fieldset>`,
   )
   .join('')}
 <footer>${btn('close', 'Review later')}${submit('Save & sync')}</footer>`,
    async (data) => {
      const choices = {}
      conflicts.forEach(({ path, l, r }, i) => {
        const mode = data.get(String(i)),
          value = data.get('edit' + i).trim()
        if (mode === 'manual' && !value) throw Error('Enter a manual value.')
        if (mode === 'manual' && path === 'telegram') {
          choices[path] = telegramUsername(value)
          return
        }
        choices[path] =
          mode === 'l'
            ? l
            : mode === 'r'
              ? r
              : mode === 'both'
                ? [l, { ...r, id: uid() }]
                : path.includes(':')
                  ? {
                      ...(l || r),
                      value: path.startsWith('phones:')
                        ? phoneDetails(value).stored
                        : value,
                      ...(path.startsWith('phones:')
                        ? { editedAt: Date.now() }
                        : {}),
                    }
                  : value
      })
      const merged = merge(base, c, remote.value, choices).result
      await save((s) => {
        if (
          !same(
            s.contacts.find((x) => x.id === id),
            c,
          )
        )
          throw Error('Local contact changed. Review again.')
        s.base[id] = remote
        if (s.conflicts[id]?.rev !== remote.rev) s.cursor = null
        delete s.conflicts[id]
        edited(s, merged)
      })
      close()
      render()
      syncAfterSave(0)
    },
    true,
  )
}
function showDetail() {
  $('.workspace').classList.add('show')
}
async function action(a, v, b) {
  const c = state && current()
  switch (a) {
    case 'check-server':
      return checkNow()
    case 'reload':
      return reloadApp(async () => {
        await queue
        if (modal.open && !modal.querySelector('.preferences'))
          throw Error('Finish editing before reloading.')
        clearSession()
      })
    case 'close':
      return close()
    case 'create':
      return passwordDialog(
        'Create local vault',
        true,
        async (password, remember) => {
          const { header, key } = await create(password)
          const enrollment = remember
            ? await prepareEnrollment(password, header)
            : null
          await install(header, key, empty(), enrollment)
        },
      )
    case 'restore':
      return restoreDialog()
    case 'demo':
      return preview()
    case 'lock':
      return lock()
    case 'logout':
      return forgetAndLock()
    case 'remember':
      return passwordDialog('Remember this device', false, async (password) => {
        const form = modal.querySelector('form')
        const wrap = await prepareEnrollment(password, disk.header)
        if (form.isConnected) enrollmentDialog(wrap)
      })
    case 'force':
      return passwordDialog(
        'Force logout other devices',
        false,
        async (password) => {
          await unlock(password, disk.header)
          if (!access && !state.auth?.refresh)
            throw Error('Reconnect Dropbox first.')
          await navigator.locks.request(
            'contacts:' + disk.header.id,
            async () => {
              controller.signal.throwIfAborted()
              if ((await load())?.revision !== disk.revision)
                throw Error(
                  'Vault changed in another tab. Reload before continuing.',
                )
              access = state.auth?.refresh ? await refresh(state.auth) : access
              const generation = await checkpoint(
                api(access, controller.signal),
                key,
                disk.header,
                true,
              )
              await save((s) => (s.generation = generation))
            },
          )
          tabs.postMessage(disk.header.id)
          close()
          notify('Other devices will lock on their next Dropbox check.')
        },
      )
    case 'menu':
      return $('.workspace').classList.toggle('menu')
    case 'back':
      return $('.workspace').classList.remove('show')
    case 'group':
    case 'filter':
      filter = v
      group = a === 'group'
      search = ''
      selected = null
      shell()
      return
    case 'select':
      selected = v
      render()
      showDetail()
      return
    case 'new':
      return edit({ ...blank(), groups: group ? filter : '' })
    case 'edit':
      return edit(c)
    case 'minus':
      return b.parentElement.remove()
    case 'add':
      b.insertAdjacentHTML('beforebegin', itemRow(v))
      b.previousElementSibling.children[1].focus()
      return
    case 'trash':
      if (c.deleted) return toggleTrash(c)
      return dialog(
        'Move to Trash?',
        `<p>Move <strong>${esc(c.name)}</strong> to Trash? You can restore this contact later.</p>
        <footer>${btn('close', 'Cancel')}<button type="submit" class="destructive">Move to Trash</button></footer>`,
        () => toggleTrash(c),
      )
    case 'empty-trash':
      return confirmPurge()
    case 'purge':
      if (c?.deleted) return confirmPurge(c)
      return
    case 'copy':
      await navigator.clipboard.writeText(v)
      return notify('Copied')
    case 'share': {
      const files = [vcFile([c])]
      // Desktop share sheets are clumsy for contacts, so show the vCard text.
      // Android Chrome may report .vcf as shareable, then reject it with
      // NotAllowedError ("Permission denied"); fall back to the same window.
      if (
        matchMedia('(any-pointer: coarse)').matches &&
        navigator.canShare?.({ files })
      )
        try {
          return await navigator.share({ files, title: c.name })
        } catch (e) {
          if (e.name === 'AbortError') return
        }
      dialog(
        'Share ' + c.name,
        `<textarea class="paste" aria-label="Contact as VCF" readonly></textarea>
        <footer>${btn('download-vcf', 'Download .vcf', 'download', 'text')}${btn('copy-text', 'Copy VCF', 'copy', 'primary')}</footer>`,
      )
      const output = modal.querySelector('textarea')
      output.value = vcard(c, state.photos)
      output.focus()
      output.select()
      output.scrollTop = 0
      return
    }
    case 'copy-text': {
      const output = modal.querySelector('textarea')
      output.select()
      try {
        await navigator.clipboard.writeText(output.value)
        return notify('Copied')
      } catch {
        throw Error('Clipboard access was blocked. Copy the selected text.')
      }
    }
    case 'download-vcf':
      return download(vcFile([c]))
    case 'import':
      return importForm()
    case 'previous':
      return importForm(review)
    case 'file':
      return $('#source').click()
    case 'example':
      modal.querySelector('textarea').value = example
      return
    case 'sync-details':
    case 'settings':
      return settings()
    case 'copy-vcf':
    case 'vcard':
    case 'csv': {
      const contacts = state.contacts.filter((c) => !c.deleted)
      if (!contacts.length) throw Error('No contacts to export.')
      if (a === 'copy-vcf') {
        const text = contacts.map((c) => vcard(c, state.photos)).join('')
        const result = $('#copyResult')
        try {
          await navigator.clipboard.writeText(text)
          result.textContent = `Copied ${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} to the clipboard.`
        } catch {
          if (!result.isConnected) return
          dialog(
            'Copy all VCF',
            '<p>Clipboard access was blocked. Copy the selected text manually.</p><textarea class="paste" aria-label="All contacts as VCF" readonly></textarea>',
          )
          const output = modal.querySelector('textarea')
          output.value = text
          output.focus()
          output.select()
        }
        return
      }
      return download(
        a === 'csv'
          ? new File([csv(contacts)], 'contacts.csv', { type: 'text/csv' })
          : vcFile(contacts),
      )
    }
    case 'backup':
      return download(
        new File(
          [JSON.stringify(await backup(key, disk.header, state))],
          'contacts.vault',
          { type: 'application/json' },
        ),
      )
    case 'connect':
      return connect()
    case 'sync':
      return sync(true)
    case 'resolve':
      return resolve(c)
    case 'disconnect':
    case 'revoke':
      if (syncing) throw Error('Wait for sync to finish.')
      if (a === 'revoke')
        await api(
          state.auth?.refresh ? await refresh(state.auth) : access,
          controller.signal,
        ).revoke()
      await save((s) => {
        delete s.auth
        delete s.account
        s.cursor = null
      })
      access = null
      problem = ''
      showSyncBar()
      side()
      return settings()
    case 'remove':
      return dialog(
        'Remove local vault?',
        `<p>This erases all contacts and credentials on this device, including unsynced changes. Dropbox files are kept. Save an encrypted backup first.</p>${input('Type DELETE to confirm', 'confirm', '', 'text', 'required pattern="DELETE"')}${actions('Remove local vault')}`,
        async () => {
          if (syncing) throw Error('Wait for sync to finish.')
          await commit(disk, null)
          lock()
        },
      )
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]')
  if (b)
    action(b.dataset.a, b.dataset.value, b).catch((e) => {
      if (e.name !== 'AbortError') fail(e)
    })
})
document.addEventListener('keydown', (e) => {
  if (!state || modal.open) return
  if (e.key === 'Escape') $('.workspace').classList.remove('show', 'menu')
  if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
    e.preventDefault()
    $('.search input').focus()
  }
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    const rows = [...document.querySelectorAll('#list button')],
      i = rows.indexOf($('#list .chosen'))
    const next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)]
    if (next) {
      e.preventDefault()
      selected = next.dataset.value
      render()
      $('#list .chosen').focus()
    }
  }
})
async function init() {
  const query = new URLSearchParams(location.search)
  const returning = query.has('code') || query.has('error')
  if (returning) {
    history.replaceState(null, '', callback)
    root.innerHTML = connecting
  }
  disk = await load()
  if (!returning) return welcome()
  try {
    authResult = await exchange(query)
    if (disk) return welcome()
    await finishConnect()
    welcome()
  } catch (e) {
    welcome()
    throw e
  }
}
init().catch(fail)
watchServer()
