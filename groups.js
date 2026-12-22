import { split } from './contacts.js'

export const groupKey = (name) => name.trim().normalize().toLowerCase()

export function groupNames(contacts) {
  const names = new Map()
  for (const contact of contacts) {
    for (const name of split(contact.groups)) {
      const key = groupKey(name)
      if (!names.has(key)) names.set(key, name)
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b))
}

// Keep the comma-separated vault format so older devices can still sync.
export function groupPicker(container, names, original) {
  const input = container.querySelector('input')
  const chips = container.querySelector('.groupChips')
  const list = container.querySelector('[role=listbox]')
  const known = new Map(names.map((name) => [groupKey(name), name]))
  const selected = new Map()
  let active = -1

  function add(text, target = selected) {
    for (const name of split(text)) {
      const key = groupKey(name)
      if (!target.has(key)) target.set(key, known.get(key) ?? name)
    }
  }
  add(original)
  const initial = [...selected.keys()]

  function renderChips() {
    chips.replaceChildren()
    for (const [key, name] of selected) {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.textContent = name
      chip.setAttribute('aria-label', `Remove ${name} from contact`)
      chip.onclick = () => {
        selected.delete(key)
        renderChips()
        input.focus()
        suggest()
      }
      chips.append(chip)
    }
  }
  function closeList() {
    active = -1
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
  }
  function choose(name) {
    add(name)
    input.value = ''
    renderChips()
    input.focus()
    suggest()
  }
  function suggest() {
    closeList()
    list.replaceChildren()
    const text = input.value.trim()
    const query = groupKey(text)
    function option(name, create = false) {
      const item = document.createElement('div')
      item.id = `group-option-${list.childElementCount}`
      item.setAttribute('role', 'option')
      item.dataset.name = name
      item.textContent = create ? `＋ Create “${name}”` : name
      if (create) item.className = 'createGroup'
      item.onclick = () => choose(name)
      list.append(item)
    }
    if (query && !known.has(query) && !selected.has(query)) option(text, true)
    for (const [key, name] of known) {
      if (!selected.has(key) && key.includes(query)) option(name)
    }
    if (list.childElementCount) {
      list.hidden = false
      list.scrollTop = 0
      input.setAttribute('aria-expanded', 'true')
    }
  }
  renderChips()
  input.onfocus = suggest
  input.onclick = suggest
  input.onblur = closeList
  // Keep the text field focused until the suggestion's click is delivered.
  list.onmousedown = (event) => event.preventDefault()
  input.oninput = (event) => {
    if (event.isComposing) return
    const comma = input.value.lastIndexOf(',')
    if (comma >= 0) {
      add(input.value.slice(0, comma))
      input.value = input.value.slice(comma + 1).trimStart()
      renderChips()
    }
    suggest()
  }
  input.onkeydown = (event) => {
    if (event.isComposing) return
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      choose(list.children[active]?.dataset.name ?? input.value)
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault()
      closeList()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (list.hidden) suggest()
      const items = list.children
      if (!items.length) return
      items[active]?.removeAttribute('aria-selected')
      if (event.key === 'ArrowDown') active = (active + 1) % items.length
      else active = active <= 0 ? items.length - 1 : active - 1
      items[active].setAttribute('aria-selected', 'true')
      input.setAttribute('aria-activedescendant', items[active].id)
      items[active].scrollIntoView({ block: 'nearest' })
    }
  }
  return () => {
    const saved = new Map(selected)
    add(input.value, saved)
    const keys = [...saved.keys()]
    if (
      keys.length === initial.length &&
      keys.every((key, i) => key === initial[i])
    )
      return original
    return [...saved.values()].join(', ')
  }
}
