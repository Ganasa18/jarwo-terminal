// Runs one plugin's worker for Jarwo Terminal (worker.rs starts it): JSON
// lines in on stdin, out on stdout. Offers the `orca` object Orca's workers get.
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import * as nodeModule from 'node:module'

const CODES = ['invalid_request', 'invalid_params', 'unknown_method', 'capability_denied', 'consent_required', 'not_permitted', 'rate_limited', 'unavailable', 'action_failed', 'cancelled', 'timeout', 'conflict', 'too_large']

// stdout carries the protocol: what the plugin prints becomes its log.
const write = process.stdout.write.bind(process.stdout)
const send = (message) => write(JSON.stringify(message) + '\n')
const text = (v) => (typeof v === 'string' ? v : v instanceof Error ? v.stack || v.message : (JSON.stringify(v) ?? String(v)))
const log = (level, ...parts) => send({ t: 'log', level, text: parts.map(text).join(' ') })
for (const [name, level] of [['log', 'info'], ['info', 'info'], ['debug', 'info'], ['warn', 'warn'], ['error', 'error']]) {
  console[name] = (...parts) => log(level, ...parts)
}
process.stdout.write = (chunk, encoding, done) => {
  log('info', String(chunk))
  const after = typeof encoding === 'function' ? encoding : done
  after?.()
  return true
}
process.on('uncaughtException', (error) => log('error', error))
process.on('unhandledRejection', (error) => log('error', error))

// Relative imports without an extension, or of `.js` that is really `.ts`, as Orca resolves them.
nodeModule.registerHooks?.({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      if (!specifier.startsWith('.')) throw error
      const base = specifier.replace(/\.m?js$/, '')
      for (const end of ['.ts', '.mts', '.js', '.mjs', '/index.ts', '/index.js', '/index.mjs']) {
        try {
          return next(base + end, context)
        } catch {
          // The next ending is tried.
        }
      }
      throw error
    }
  }
})

const fail = (code, message) => Object.assign(new Error(message), { code, retryable: ['rate_limited', 'unavailable', 'timeout'].includes(code) })
const plain = (error) => ({ code: CODES.includes(error?.code) ? error.code : 'action_failed', message: error?.message ?? String(error) })
const json = (v) => (v === undefined ? null : v)

const calls = new Map()
let nextCall = 1
const methods = new Set()

function call(method, params, options) {
  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) return reject(fail('cancelled', 'cancelled'))
    const id = nextCall++
    const stop = () => {
      calls.delete(id)
      reject(fail('cancelled', 'cancelled'))
    }
    options?.signal?.addEventListener('abort', stop, { once: true })
    calls.set(id, (message) => {
      options?.signal?.removeEventListener('abort', stop)
      if (message.ok) resolve(message.value)
      else reject(fail(message.error.code, message.error.message))
    })
    send({ t: 'call', id, method, params: params ?? {} })
  })
}

/** name → a set of handlers; `add` gives back how to stop. */
function listeners() {
  const map = new Map()
  return {
    add(name, handler) {
      if (!map.has(name)) map.set(name, new Set())
      const entry = { handler }
      map.get(name).add(entry)
      return { dispose: () => void map.get(name).delete(entry) }
    },
    of: (name) => [...(map.get(name) ?? [])].map((e) => e.handler),
    clear: () => map.clear()
  }
}

const commands = new Map()
const handlers = new Map()
const events = listeners()
const hooks = listeners()
const changes = listeners()

function one(map, id, handler) {
  map.set(id, handler)
  return { dispose: () => void (map.get(id) === handler && map.delete(id)) }
}

const CONTINUE = Symbol('next')

async function runHook(name, event) {
  let current = event
  for (const handler of hooks.of(name)) {
    let changed
    const result = await handler(current, (next) => {
      changed = next ?? current
      return CONTINUE
    })
    if (result !== undefined && result !== null && result !== CONTINUE) return { stop: result }
    if (changed) current = changed
  }
  return { event: current }
}

function api(start) {
  const value = (method, key) => call(method, { key }).then((r) => r.value)
  return Object.freeze({
    api: Object.freeze(start.api),
    commands: { register: (id, handler) => one(commands, id, handler) },
    events: { on: events.add },
    hooks: { on: hooks.add },
    host: { call, has: (method) => methods.has(method) },
    panels: {
      handle: (name, handler) => one(handlers, name, handler),
      post: (event, payload, options) => send({ t: 'post', event, payload: json(payload), panel: options?.panel ?? null })
    },
    storage: {
      get: (key) => value('storage.get', key),
      set: (key, v) => call('storage.set', { key, value: json(v) }),
      delete: (key) => call('storage.delete', { key }),
      keys: () => call('storage.keys').then((r) => r.keys),
      onDidChange: (handler) => changes.add('storage', handler)
    },
    settings: {
      get: (key) => call('settings.get').then((r) => (key === undefined ? r.settings : (r.settings[key] ?? null))),
      set: (key, v) => call('settings.set', { key, value: json(v) }),
      onDidChange: (handler) => changes.add('settings', handler)
    },
    secrets: {
      get: (key) => value('secrets.get', key),
      set: (key, v) => call('secrets.set', { key, value: v }),
      delete: (key) => call('secrets.delete', { key }),
      onDidChange: (handler) => changes.add('secrets', handler)
    },
    grantedCapabilities: Object.freeze(start.capabilities),
    log: (message) => log('info', message)
  })
}

let plugin = null

async function start(message) {
  try {
    message.methods.forEach((m) => methods.add(m))
    plugin = await import(pathToFileURL(message.main).href)
    if (typeof plugin.default !== 'function') throw new Error('main harus meng-export default function activate(orca)')
    await plugin.default(api(message))
    send({ t: 'ready' })
  } catch (error) {
    send({ t: 'fail', error: text(error) })
    setTimeout(() => process.exit(1), 50)
  }
}

const running = new Map()

async function answer(message) {
  const controller = new AbortController()
  running.set(message.id, controller)
  const { signal } = controller
  try {
    let value
    if (message.kind === 'hook') value = await runHook(message.name, message.input)
    else if (message.kind === 'command') {
      const handler = commands.get(message.name)
      if (!handler) throw fail('unknown_method', `perintah ${message.name} tidak didaftarkan worker`)
      value = await handler(message.input, { signal })
    } else {
      const handler = handlers.get(message.name)
      if (!handler) throw fail('unknown_method', `worker tidak menjawab ${message.name}`)
      value = await handler(message.input ?? undefined, { panel: message.panel, signal })
    }
    send({ t: 'res', id: message.id, ok: true, value: json(value) })
  } catch (error) {
    if (!CODES.includes(error?.code)) log('error', error)
    send({ t: 'res', id: message.id, ok: false, error: plain(error) })
  } finally {
    running.delete(message.id)
  }
}

function deliver(list, payload) {
  for (const handler of list) Promise.resolve().then(() => handler(payload)).catch((error) => log('error', error))
}

async function stop() {
  try {
    await Promise.race([Promise.resolve(plugin?.deactivate?.()), new Promise((r) => setTimeout(r, 2000))])
  } catch (error) {
    log('error', error)
  }
  process.exit(0)
}

const lines = createInterface({ input: process.stdin })
lines.on('line', (line) => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  if (message.t === 'start') void start(message)
  else if (message.t === 'req') void answer(message)
  else if (message.t === 'cancel') running.get(message.id)?.abort()
  else if (message.t === 'res') {
    const done = calls.get(message.id)
    calls.delete(message.id)
    done?.(message)
  } else if (message.t === 'event') deliver(events.of(message.name), message.payload)
  else if (message.t === 'change') deliver(changes.of(message.what), { key: message.key })
  else if (message.t === 'stop') void stop()
})
// Jarwo closed: the worker goes with it.
lines.on('close', stop)
