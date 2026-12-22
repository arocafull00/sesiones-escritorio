const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

const PARSED_LIMIT = 60
const IDLE_LIMIT = 6
const FRESH_MS = 24 * 60 * 60 * 1000
const WATCHED_MS = 30 * 60 * 1000

const LIVE_DIR = path.join(os.homedir(), '.claude', 'sessions')

const cache = new Map()

function findDesktopRoot() {
  const local = process.env.LOCALAPPDATA ?? ''
  const roaming = process.env.APPDATA ?? ''
  const packages = path.join(local, 'Packages')
  let names = []
  try {
    names = fs.readdirSync(packages).filter(name => name.startsWith('Claude_'))
  } catch {}
  const candidates = [
    ...names.map(name =>
      path.join(packages, name, 'LocalCache', 'Roaming', 'Claude'),
    ),
    path.join(roaming, 'Claude'),
  ].map(base => path.join(base, 'claude-code-sessions'))
  return candidates.find(dir => fs.existsSync(dir)) ?? null
}

const listDir = dir =>
  fsp.readdir(dir, { withFileTypes: true }).catch(() => [])

const isAlive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

async function readLive() {
  const entries = await listDir(LIVE_DIR)
  const read = await Promise.all(
    entries
      .filter(entry => entry.name.endsWith('.json'))
      .map(async entry => {
        try {
          return JSON.parse(
            await fsp.readFile(path.join(LIVE_DIR, entry.name), 'utf8'),
          )
        } catch {
          return null
        }
      }),
  )
  return read.filter(
    one => one && one.kind === 'interactive' && isAlive(one.pid),
  )
}

async function listFiles(root) {
  const files = []
  for (const org of await listDir(root)) {
    if (!org.isDirectory()) continue
    for (const account of await listDir(path.join(root, org.name))) {
      if (!account.isDirectory()) continue
      const dir = path.join(root, org.name, account.name)
      for (const file of await listDir(dir)) {
        if (/^local_.+\.json$/.test(file.name)) {
          files.push({ id: file.name.slice(0, -5), file: path.join(dir, file.name) })
        }
      }
    }
  }
  const stated = await Promise.all(
    files.map(async one => {
      try {
        return { ...one, mtime: (await fsp.stat(one.file)).mtimeMs }
      } catch {
        return null
      }
    }),
  )
  return stated.filter(Boolean).sort((a, b) => b.mtime - a.mtime)
}

async function readRecord({ id, file, mtime }) {
  const known = cache.get(id)
  if (known?.mtime === mtime) return known.record
  try {
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'))
    const record = {
      id,
      title: raw.title || 'Sin título',
      cwd: raw.originCwd || raw.cwd || '',
      isArchived: Boolean(raw.isArchived),
      activityAt: raw.lastActivityAt ?? raw.createdAt ?? 0,
      endedAt: raw.lastTurnEdgeAt ?? 0,
      focusedAt: raw.lastFocusedAt ?? 0,
      hasFailed: Boolean(raw.error),
    }
    cache.set(id, { mtime, record })
    return record
  } catch {
    return known?.record ?? null
  }
}

const folderOf = cwd => cwd.split(/[\\/]/).filter(Boolean).pop() ?? ''

const wasOnScreen = (record, records) =>
  !records.some(
    other =>
      other.focusedAt > record.focusedAt && other.focusedAt <= record.endedAt,
  )

function stateOf(record, live, seenAt, now, records = []) {
  if (live?.status === 'waiting') return 'needs_input'
  if (live && live.status !== 'idle') return 'working'
  if (!record) return 'idle'
  const isUnseen = record.endedAt > Math.max(record.focusedAt, seenAt)
  if (!isUnseen || now - record.endedAt > FRESH_MS) return 'idle'
  if (now - record.endedAt > WATCHED_MS && wasOnScreen(record, records)) {
    return 'idle'
  }
  return record.hasFailed ? 'failed' : 'finished'
}

async function readSessions(root, seen, now = Date.now()) {
  const [live, files] = await Promise.all([
    readLive(),
    root ? listFiles(root) : [],
  ])
  const liveByHost = new Map(
    live.filter(one => one.hostSessionId).map(one => [one.hostSessionId, one]),
  )
  const wanted = files.filter(
    (one, index) => index < PARSED_LIMIT || liveByHost.has(one.id),
  )
  const records = (await Promise.all(wanted.map(readRecord))).filter(
    record => record && !record.isArchived,
  )
  const known = new Set(files.map(one => one.id))

  const rows = records.map(record => {
    const own = liveByHost.get(record.id)
    const state = stateOf(record, own, seen[record.id] ?? 0, now, records)
    const isActive = state === 'working' || state === 'needs_input'
    return {
      id: record.id,
      title: record.title,
      folder: folderOf(record.cwd),
      state,
      at: isActive ? own.statusUpdatedAt : record.activityAt,
      canOpen: true,
    }
  })

  for (const one of live) {
    if (one.hostSessionId && known.has(one.hostSessionId)) continue
    rows.push({
      id: one.hostSessionId ?? one.sessionId,
      title: one.name || 'Sin título',
      folder: folderOf(one.cwd ?? ''),
      state: stateOf(null, one, 0, now),
      at: one.statusUpdatedAt ?? one.startedAt,
      canOpen: Boolean(one.hostSessionId),
    })
  }

  rows.sort((a, b) => b.at - a.at)
  let idle = 0
  return rows.filter(row => row.state !== 'idle' || ++idle <= IDLE_LIMIT)
}

module.exports = { LIVE_DIR, findDesktopRoot, readSessions }
