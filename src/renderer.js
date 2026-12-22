const GROUPS = [
  { title: 'Te necesitan', states: ['needs_input', 'failed'], kind: 'alert' },
  { title: 'Trabajando', states: ['working'], kind: 'working' },
  { title: 'Terminadas', states: ['finished'], kind: 'finished' },
  { title: 'En reposo', states: ['idle'], kind: 'idle' },
]

const LABELS = {
  needs_input: 'Te necesita',
  failed: 'Ha fallado',
  working: 'Trabajando',
  finished: 'Terminada',
  idle: 'En reposo',
}

const shell = document.getElementById('panel')
const list = document.getElementById('list')
const toggle = document.getElementById('toggle')
const nodes = new Map()
let rows = []
let leaving = null

const ageOf = at => {
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000))
  if (minutes < 1) return 'ahora'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`
  return `${Math.floor(minutes / 1440)} d`
}

const make = (tag, className) => {
  const node = document.createElement(tag)
  node.className = className
  return node
}

const write = (node, text) => {
  if (node.textContent !== text) node.textContent = text
}

function rowNode(row) {
  const known = nodes.get(row.id)
  if (known && known.canOpen === row.canOpen) return known
  const node = make(row.canOpen ? 'button' : 'div', 'row')
  const cat = make('span', 'cat')
  const words = make('span', 'words')
  const title = make('span', 'title')
  const meta = make('span', 'meta')
  cat.setAttribute('role', 'img')
  words.append(title, meta)
  node.append(cat, words)
  if (row.canOpen) {
    node.type = 'button'
    node.addEventListener('click', () => window.panel.open(row.id))
  }
  const made = { node, cat, title, meta, canOpen: row.canOpen }
  nodes.set(row.id, made)
  return made
}

function drawRow(row) {
  const { node, cat, title, meta } = rowNode(row)
  const className = `cat ${row.state}`
  if (cat.className !== className) cat.className = className
  cat.setAttribute('aria-label', LABELS[row.state])
  write(title, row.title)
  write(
    meta,
    [row.state === 'failed' && 'Ha fallado', row.folder, ageOf(row.at)]
      .filter(Boolean)
      .join(' · '),
  )
  node.title = row.title
  return node
}

const sync = (parent, children) => {
  children.forEach((child, index) => {
    if (parent.children[index] !== child) {
      parent.insertBefore(child, parent.children[index] ?? null)
    }
  })
  while (parent.children.length > children.length) parent.lastChild.remove()
}

function draw() {
  const ids = new Set(rows.map(row => row.id))
  for (const id of nodes.keys()) if (!ids.has(id)) nodes.delete(id)

  const sections = GROUPS.flatMap(group => {
    const own = rows.filter(row => group.states.includes(row.state))
    if (own.length === 0) return []
    group.node ??= make('section', group.kind)
    group.heading ??= document.createElement('h2')
    write(
      group.heading,
      group.kind === 'idle' ? group.title : `${group.title} ${own.length}`,
    )
    sync(group.node, [group.heading, ...own.map(drawRow)])
    return [group.node]
  })
  if (sections.length === 0) {
    const empty = make('p', 'empty')
    write(empty, 'No hay sesiones abiertas')
    sections.push(empty)
  }
  sync(list, sections)
  shell.classList.toggle(
    'resting',
    rows.every(row => row.state === 'idle'),
  )
  measure()
}

function measure() {
  const header = shell.querySelector('header')
  window.panel.resize(header.offsetHeight + list.scrollHeight + 2)
}

window.panel.onSessions(next => {
  rows = next
  draw()
})

window.panel.onMode(mode => {
  shell.classList.toggle('narrow', !mode.isWide)
  write(toggle, mode.isCollapsed ? 'Fijar' : 'Solo gatos')
  measure()
})

toggle.addEventListener('click', () => window.panel.toggle())

document
  .getElementById('minimize')
  .addEventListener('click', () => window.panel.minimize())

document.documentElement.addEventListener('mouseenter', () => {
  clearTimeout(leaving)
  window.panel.hover(true)
})

document.documentElement.addEventListener('mouseleave', () => {
  clearTimeout(leaving)
  leaving = setTimeout(() => window.panel.hover(false), 300)
})

window.addEventListener('resize', measure)
setInterval(draw, 30_000)
document.fonts.ready.then(measure)
window.panel.ready()
