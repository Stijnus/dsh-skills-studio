import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const PACKAGE_NAME = 'dsh-skills-studio'
const VERSION_PATH = '/skills-studio/version'
const SUBJECT = { kind: 'bundle', pkg: { name: PACKAGE_NAME } }
const RAIL_SELECTOR = `[data-plugin-detail="${PACKAGE_NAME}"] [data-package-info]`

const CHECKED_AT = Date.UTC(2027, 0, 1, 14, 2)
const UP_TO_DATE = {
  ok: true,
  name: PACKAGE_NAME,
  current: '0.3.0',
  latest: '0.3.0',
  status: 'up-to-date',
  registry: 'https://registry.npmjs.org',
  npmUrl: 'https://www.npmjs.com/package/dsh-skills-studio',
  releaseUrl: 'https://github.com/Stijnus/dsh-skills-studio/releases/latest',
  checkedAt: CHECKED_AT,
}
const UPDATE = {
  ...UP_TO_DATE,
  latest: '0.3.1',
  status: 'update-available',
  releaseUrl: 'https://github.com/Stijnus/dsh-skills-studio/releases/tag/v0.3.1',
}

function makeNode(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    className: '',
    id: '',
    attrs: {},
    children: [],
    textContent: '',
    setAttribute(name, value) { this.attrs[name] = value },
    append(child) { this.children.push(child); child.parent = this },
    appendChild(child) { this.children.push(child); child.parentNode = this },
    removeChild(child) {
      const at = this.children.indexOf(child)
      if (at >= 0) this.children.splice(at, 1)
    },
    remove() {
      const at = this.parent?.children.indexOf(this) ?? -1
      if (at >= 0) this.parent.children.splice(at, 1)
    },
  }
}

/** Load client.js with a tiny hook runtime, a fake rail, and slot capture. */
async function mount({ version = UP_TO_DATE, versionFail = false } = {}) {
  let definition
  const registrations = new Map()
  const requests = []
  const portals = []
  const created = []
  const effects = []
  const state = []
  const refs = []
  const effectStates = []
  let index = 0
  let refIndex = 0
  let effectIndex = 0

  const react = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => {
      const at = index++
      if (!(at in state)) state[at] = typeof initial === 'function' ? initial() : initial
      return [state[at], (value) => {
        state[at] = typeof value === 'function' ? value(state[at]) : value
      }]
    },
    useReducer: (reducer, initial) => {
      const at = index++
      if (!(at in state)) state[at] = initial
      return [state[at], (value) => { state[at] = reducer(state[at], value) }]
    },
    useEffect: (fn, deps) => {
      const at = effectIndex++
      const previous = effectStates[at]
      const same = previous !== undefined && deps !== undefined && previous.deps !== undefined
        && previous.deps.length === deps.length
        && deps.every((dep, position) => Object.is(dep, previous.deps[position]))
      if (same) return
      effectStates[at] = { deps }
      effects.push(fn)
    },
    useRef: () => {
      const at = refIndex++
      if (!(at in refs)) refs[at] = { current: null }
      return refs[at]
    },
    useSyncExternalStore: (_subscribe, read) => read(),
  }

  const aside = makeNode('aside')
  const head = makeNode('head')
  const document = {
    head,
    querySelector: (selector) => selector === RAIL_SELECTOR ? aside : null,
    getElementById: (id) => head.children.find((node) => node.id === id) ?? null,
    createElement: (tag) => {
      const node = makeNode(tag)
      created.push(node)
      return node
    },
  }
  const reactDom = {
    createPortal: (children, container) => {
      const portal = { type: 'portal', props: {}, children, container }
      portals.push(portal)
      return portal
    },
  }

  const fetch = async (path) => {
    requests.push(path)
    if (path.startsWith(VERSION_PATH)) {
      if (versionFail) throw new Error('offline')
      return Response.json(version)
    }
    if (path.startsWith('/skills-studio/api/state')) {
      return Response.json({ ok: true, version: 1, roots: [], skills: [], libraries: [], catalog: null, conflicts: [], stats: {} })
    }
    throw new Error(`Unexpected request to ${path}`)
  }

  const window = {
    __ModuleLoader__: { load: (value) => { definition = value } },
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    removeEventListener() {},
  }
  vm.runInNewContext(source, {
    window,
    document,
    fetch,
    Response,
    AbortController,
    ReadableStream,
    TextDecoder,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout() {},
  })
  const module = definition.factory((id) => {
    if (id === 'react') return react
    if (id === 'react-dom') return reactDom
    return {}
  })
  module.apply({
    get(name) {
      if (name === 'slots') {
        return {
          inject: (_name, fn) => fn(),
          register: (spec, component) => {
            registrations.set(spec.name, { spec, component })
            return () => {}
          },
        }
      }
      if (name === 'locale') {
        return { bind: () => (key) => key, register() {} }
      }
      return undefined
    },
    effect: (fn) => { fn() },
  })
  await new Promise((resolve) => setImmediate(resolve))

  function expand(node) {
    if (node === null || node === undefined || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(expand)
    if (typeof node.type === 'function') return expand(node.type(node.props))
    return {
      ...node,
      children: node.children === undefined
        ? node.children
        : Array.isArray(node.children) ? node.children.map(expand) : expand(node.children),
    }
  }
  function render(name, props) {
    index = 0
    refIndex = 0
    effectIndex = 0
    effects.length = 0
    const { component } = registrations.get(name)
    const element = component(props)
    if (element === null || element === undefined) return null
    return expand(element)
  }
  function runEffects() {
    for (const fn of [...effects]) fn()
  }
  return { registrations, requests, portals, created, aside, head, render, runEffects }
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve))
}

function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') {
    if (node.type === 'style') return ''
    return textOf(node.children)
  }
  return ''
}

function findNode(node, predicate) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findNode(child, predicate)
      if (hit !== null) return hit
    }
    return null
  }
  if (predicate(node)) return node
  return findNode(node.children, predicate)
}

/** Render the bundle-settings slot, attach the rail card, and settle its first check. */
async function mountRail(view) {
  assert.equal(view.render('plugins.bundle.settings', { subject: SUBJECT }), null)
  view.runEffects()
  assert.equal(view.aside.children.length, 1, 'one rail container is appended')
  const container = view.aside.children[0]
  assert.equal(container.className, 'dsm-version-rail')
  assert.equal(container.attrs['data-plugin-version-rail'], '')
  const loading = view.render('plugins.bundle.settings', { subject: SUBJECT })
  assert.match(textOf(loading), /Latest release/)
  assert.match(textOf(loading), /Checking…/)
  view.runEffects()
  await flush()
  await flush()
  const tree = view.render('plugins.bundle.settings', { subject: SUBJECT })
  return { container, tree }
}

test('the bundle config slot reuses the existing Skills page and adds a summary', async () => {
  const view = await mount()
  assert.equal(view.registrations.get('plugins.bundle.config').spec.key, PACKAGE_NAME)
  assert.equal(view.registrations.get('plugins.bundle.settings').spec.id, 'skills-studio-version')
  assert.equal(view.registrations.get('settings.section').spec.id, 'skills')

  const summary = view.render('plugins.bundle.config', { view: 'summary' })
  assert.match(textOf(summary), /Manage installed skills, libraries, and version status\./)

  const page = view.render('plugins.bundle.config', { view: 'page' })
  const text = textOf(page)
  assert.match(text, /Agent skills/)
  assert.match(text, /Skills/)
  assert.ok(findNode(page, (node) => node.props?.className === 'dsm-root'), 'the existing Skills section is rendered')
})

test('version information mounts in the right rail below the native version facts', async () => {
  const view = await mount()
  const { container, tree } = await mountRail(view)
  assert.equal(view.portals.at(-1).container, container)
  const text = textOf(tree)
  assert.match(text, /Latest release/)
  assert.doesNotMatch(text, /Current version/)
  assert.match(text, /Up to date/)
  assert.match(text, /Latest version/)
  assert.match(text, /Last checked at \d{2}:\d{2}/)
  assert.equal(view.requests.filter((path) => path.startsWith(VERSION_PATH)).length, 1)
  assert.equal(view.requests.at(-1), VERSION_PATH)

  const button = findNode(tree, (node) => node.type === 'button' && node.props?.className === 'dsm-version__check')
  assert.ok(button, 'Check again button is rendered')
  button.props.onClick()
  await flush()
  await flush()
  view.render('plugins.bundle.settings', { subject: SUBJECT })
  const checks = view.requests.filter((path) => path.startsWith(VERSION_PATH))
  assert.equal(checks.length, 2)
  assert.equal(checks[1], `${VERSION_PATH}?refresh=1`)
})

test('the rail card offers the release link when a newer version exists', async () => {
  const view = await mount({ version: UPDATE })
  const { tree } = await mountRail(view)
  const text = textOf(tree)
  assert.match(text, /Update available: 0\.3\.1/)
  assert.match(text, /linked from a local folder/)
  const link = findNode(tree, (node) => node.type === 'a' && node.props?.className === 'dsm-version__link')
  assert.ok(link, 'release link is rendered')
  assert.equal(link.props.href, UPDATE.releaseUrl)
  assert.match(textOf(link), /View release/)
})

test('the rail card reports ahead, unpublished, and unknown versions', async () => {
  const ahead = await mount({ version: { ...UP_TO_DATE, status: 'ahead', current: '0.3.1', latest: '0.3.0' } })
  const aheadText = textOf((await mountRail(ahead)).tree)
  assert.match(aheadText, /Ahead of npm/)
  assert.match(aheadText, /This local copy \(0\.3\.1\) is newer than the latest release \(0\.3\.0\)\./)

  const unpublished = await mount({ version: { ...UP_TO_DATE, status: 'unpublished', latest: null } })
  const unpublishedText = textOf((await mountRail(unpublished)).tree)
  assert.match(unpublishedText, /Not published on npm/)
  assert.doesNotMatch(unpublishedText, /Latest version/)

  const unknown = await mount({ version: { ...UP_TO_DATE, status: 'unknown', current: 'dev', latest: '0.3.0' } })
  const unknownText = textOf((await mountRail(unknown)).tree)
  assert.match(unknownText, /Couldn’t compare versions/)
  assert.match(unknownText, /Installed dev, latest 0\.3\.0\./)
})

test('the rail card reports an unreachable registry with a retryable button', async () => {
  const view = await mount({ versionFail: true })
  const { tree } = await mountRail(view)
  assert.match(textOf(tree), /Couldn’t check for updates/)
  const button = findNode(tree, (node) => node.type === 'button' && node.props?.className === 'dsm-version__check')
  assert.equal(button.props.disabled, false)
})

test('the rail card renders only for its own bundle and does not touch the rail otherwise', async () => {
  const view = await mount()
  const other = view.render('plugins.bundle.settings', { subject: { kind: 'bundle', pkg: { name: 'other-plugin' } } })
  assert.equal(other, null)
  assert.equal(view.aside.children.length, 0)
  assert.equal(view.created.filter((node) => node.className === 'dsm-version-rail').length, 0)
})
