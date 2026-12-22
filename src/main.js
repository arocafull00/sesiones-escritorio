const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const { LIVE_DIR, findDesktopRoot, readSessions } = require('./sessions')

const WIDE = 300
const NARROW = 76
const GAP = 8
const DEFAULT_TOP = 88
const POLL_MS = 10_000
const DEBOUNCE_MS = 400

let win = null
let tray = null
let root = null
let height = 200
let isHovered = false
let isDragging = false
let isReading = false
let isStale = false
let debounce = null
let settle = null
let leaving = null
let watched = new Map()
let sent = ''
let settings = {
  isCollapsed: false,
  side: 'right',
  inset: GAP,
  top: DEFAULT_TOP,
  displayId: null,
  origin: null,
  seen: {},
}

const settingsFile = () => path.join(app.getPath('userData'), 'panel.json')

function loadSettings() {
  try {
    settings = {
      ...settings,
      ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')),
    }
  } catch {}
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings))
  } catch (error) {
    console.error(error)
  }
}

const originOf = one => `${one.bounds.x},${one.bounds.y}`

function display() {
  const all = screen.getAllDisplays()
  return (
    all.find(one => originOf(one) === settings.origin) ??
    all.find(one => one.id === settings.displayId) ??
    screen.getPrimaryDisplay()
  )
}

const isWide = () => !settings.isCollapsed || isHovered

const clamp = (value, max) => Math.max(0, Math.min(value, max))

function place() {
  if (!win || isDragging || win.isMinimized()) return
  const area = display().workArea
  const width = isWide() ? WIDE : NARROW
  const fitted = Math.min(height, area.height)
  const room = area.width - width
  const left = settings.side === 'left' ? settings.inset : room - settings.inset
  const next = {
    x: area.x + clamp(left, room),
    y: area.y + clamp(settings.top, area.height - fitted),
    width,
    height: fitted,
  }
  const now = win.getBounds()
  if (Object.keys(next).every(key => next[key] === now[key])) return
  win.setBounds(next)
}

function sendMode() {
  win?.webContents.send('mode', {
    isWide: isWide(),
    isCollapsed: settings.isCollapsed,
  })
}

function watchDir(dir, recursive) {
  if (!dir || watched.has(dir)) return
  try {
    const watcher = fs.watch(dir, { recursive }, refreshSoon)
    watcher.on('error', () => {
      watcher.close()
      watched.delete(dir)
    })
    watched.set(dir, watcher)
  } catch {}
}

function refreshSoon() {
  if (debounce) return
  debounce = setTimeout(() => {
    debounce = null
    void refresh()
  }, DEBOUNCE_MS)
}

async function refresh() {
  if (isReading) {
    isStale = true
    return
  }
  isReading = true
  try {
    root ??= findDesktopRoot()
    watchDir(LIVE_DIR, false)
    watchDir(root, true)
    const rows = await readSessions(root, settings.seen)
    const drawn = JSON.stringify(rows)
    if (drawn !== sent) {
      sent = drawn
      win?.webContents.send('sessions', rows)
      tray?.setToolTip(summary(rows))
    }
  } catch (error) {
    console.error(error)
  } finally {
    isReading = false
    if (isStale) {
      isStale = false
      refreshSoon()
    }
  }
}

function summary(rows) {
  const count = state => rows.filter(row => row.state === state).length
  const needed = count('needs_input') + count('failed')
  return `${needed} te necesitan, ${count('working')} trabajando`
}

function openSession(id) {
  if (!/^local_[\w-]+$/.test(id)) return
  const limit = Date.now() - 7 * 24 * 60 * 60 * 1000
  settings.seen = Object.fromEntries(
    Object.entries({ ...settings.seen, [id]: Date.now() }).filter(
      ([, at]) => at > limit,
    ),
  )
  saveSettings()
  void shell.openExternal(`claude://claude.ai/epitaxy/${id}`)
  void refresh()
}

function toggleCollapsed() {
  settings.isCollapsed = !settings.isCollapsed
  isHovered = false
  saveSettings()
  sendMode()
  place()
}

const isShown = () => win.isVisible() && !win.isMinimized()

function show() {
  if (win.isMinimized()) win.restore()
  else win.showInactive()
}

function toggleVisible() {
  if (isShown()) win.hide()
  else show()
}

function minimize() {
  clearTimeout(leaving)
  isHovered = false
  win.setFocusable(true)
  win.setSkipTaskbar(false)
  win.minimize()
}

function onRestored() {
  setTimeout(() => {
    if (win.isMinimized()) return
    if (win.isFocused()) win.blur()
    win.setFocusable(false)
    win.setSkipTaskbar(true)
    win.setAlwaysOnTop(false)
    win.setAlwaysOnTop(true, 'pop-up-menu')
    sendMode()
    place()
  }, 100)
}

function openTrayMenu() {
  tray.popUpContextMenu(
    Menu.buildFromTemplate([
      {
        label: isShown() ? 'Ocultar panel' : 'Mostrar panel',
        click: toggleVisible,
      },
      {
        label: 'Solo gatos',
        type: 'checkbox',
        checked: settings.isCollapsed,
        click: toggleCollapsed,
      },
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        enabled: app.isPackaged,
        click: item => app.setLoginItemSettings({ openAtLogin: item.checked }),
      },
      { type: 'separator' },
      { label: 'Salir', click: () => app.quit() },
    ]),
  )
}

function startDrag() {
  clearTimeout(settle)
  isDragging = true
}

function endDrag() {
  if (!isDragging) return
  clearTimeout(settle)
  settle = setTimeout(() => {
    const bounds = win.getBounds()
    const over = screen.getDisplayMatching(bounds)
    const area = over.workArea
    const left = bounds.x - area.x
    const right = area.width - left - bounds.width
    settings.displayId = over.id
    settings.origin = originOf(over)
    settings.side = left < right ? 'left' : 'right'
    settings.inset = Math.max(0, Math.min(left, right))
    settings.top = Math.max(0, bounds.y - area.y)
    isDragging = false
    saveSettings()
    place()
  }, 250)
}

function isCursorInside() {
  const { x, y } = screen.getCursorScreenPoint()
  const bounds = win.getBounds()
  return (
    x >= bounds.x &&
    x < bounds.x + bounds.width &&
    y >= bounds.y &&
    y < bounds.y + bounds.height
  )
}

function setHovered(isInside) {
  clearTimeout(leaving)
  if (!settings.isCollapsed || isHovered === isInside) return
  if (!isInside && (isDragging || isCursorInside())) {
    leaving = setTimeout(() => setHovered(false), 300)
    return
  }
  isHovered = isInside
  sendMode()
  place()
}

function createWindow() {
  win = new BrowserWindow({
    width: WIDE,
    height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    title: 'Sesiones de Claude',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.setAlwaysOnTop(true, 'pop-up-menu')
  win.on('will-move', startDrag)
  win.on('moved', endDrag)
  win.on('restore', onRestored)
  void win.loadFile(path.join(__dirname, 'index.html'))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => win && show())
  app.on('window-all-closed', () => app.quit())

  app.whenReady().then(() => {
    loadSettings()
    createWindow()
    tray = new Tray(
      nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')),
    )
    tray.on('click', toggleVisible)
    tray.on('right-click', openTrayMenu)
    for (const event of [
      'display-added',
      'display-removed',
      'display-metrics-changed',
    ]) {
      screen.on(event, place)
    }
    setInterval(refresh, POLL_MS)
  })

  ipcMain.on('ready', () => {
    sent = ''
    sendMode()
    void refresh()
  })
  ipcMain.on('resize', (_, wanted) => {
    if (!Number.isFinite(wanted) || wanted <= 0) return
    height = Math.ceil(wanted)
    place()
    if (!win.isVisible() && !win.hasShown) {
      win.hasShown = true
      win.showInactive()
    }
  })
  ipcMain.on('hover', (_, isInside) => setHovered(Boolean(isInside)))
  ipcMain.on('toggle', toggleCollapsed)
  ipcMain.on('minimize', minimize)
  ipcMain.on('open', (_, id) => openSession(String(id)))
}
