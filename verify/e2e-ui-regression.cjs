#!/usr/bin/env node
/**
 * Browser regression E2E for the current dsh-skills-studio client.
 *
 * Drives a scratch DSH web instance (real Settings > Skills page) with a small
 * fixture: writable e2e-alpha, e2e-beta, e2e-gamma, lib-update; read-only
 * e2e-readonly; library e2e-library with lib-new and lib-update. Verifies the
 * stale-save Reload from disk flow, focus restoration after inline confirmation
 * cancel, search-empty state, add/delete, update/install, and console cleanliness.
 *
 * Usage:
 *   node e2e-ui-regression.cjs --url <scratch-url-with-token> --writable <dir> \
 *     --screenshots <dir> --out <file>
 */
const fs = require('node:fs')
const path = require('node:path')

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    '/Users/stijnus/.npm-global/lib/node_modules/@playwright/cli/node_modules/playwright-core',
    '/Users/stijnus/.dsh/profiles/desktop/node_modules/playwright-core',
  ].filter(Boolean)
  for (const candidate of candidates) {
    try { return require(candidate) } catch {}
  }
  try { return require('playwright-core') } catch {}
  throw new Error('playwright-core not found; set PLAYWRIGHT_CORE')
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    const key = argv[i].slice(2)
    const value = argv[i + 1]
    if (value === undefined) throw new Error(`missing value for ${argv[i]}`)
    out[key] = value
    i++
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const URL = args.url
const EMPTY_URL = args['empty-url']
const WRITABLE = args.writable
const SHOTS = args.screenshots
const OUT = args.out
if (!URL || !WRITABLE || !SHOTS || !OUT) {
  console.error('usage: node e2e-ui-regression.cjs --url URL --writable DIR --screenshots DIR --out FILE')
  process.exit(2)
}
fs.mkdirSync(SHOTS, { recursive: true })

const results = []
const consoleErrors = []
const pageErrors = []
const apiLog = []
const startedAt = new Date().toISOString()
const ADDED = 'e2e-added'
const ALPHA_PATH = path.join(WRITABLE, 'e2e-alpha', 'SKILL.md')
const ALPHA_ORIGINAL = fs.readFileSync(ALPHA_PATH, 'utf8')
const ALPHA_UPDATED_DESCRIPTION = 'Alpha fixture changed on disk by the browser E2E.'

function record(id, expected, observed, pass, evidence) {
  results.push({ id, expected, observed, pass, ...(evidence ? { evidence } : {}) })
  console.log(`${pass ? 'PASS' : 'FAIL'} ui/${id}${pass ? '' : ` — expected ${JSON.stringify(expected)} observed ${JSON.stringify(observed)}`}`)
}

async function shot(page, name) {
  const file = path.join(SHOTS, `${name}.png`)
  await page.screenshot({ path: file, fullPage: false })
  return file
}

async function ensureSkillsOpen(page) {
  const root = page.locator('[role="dialog"] .dsm-root')
  if ((await root.count()) > 0 && await root.first().isVisible().catch(() => false)) return root
  await page.keyboard.press('Escape').catch(() => {})
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('menuitem', { name: /Settings/ }).click()
  await page.waitForTimeout(1200)
  const dialog = page.getByRole('dialog')
  const skillsButton = dialog.getByRole('button', { name: 'Skills', exact: true })
  await skillsButton.click()
  await page.locator('.dsm-root').waitFor({ state: 'visible', timeout: 15000 })
  await page.waitForTimeout(800)
  return root
}

async function openSkillsSection(page) {
  const cont = page.getByRole('button', { name: 'Continue' })
  if (await cont.count()) {
    await cont.first().click().catch(() => {})
    await page.waitForTimeout(500)
  }
  await page.keyboard.press('Escape').catch(() => {})
  await page.waitForTimeout(300)
  await ensureSkillsOpen(page)
}

let browserRef = null;
(async () => {
  const { chromium } = loadPlaywright()
  const browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  })
  browserRef = browser
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
    const page = await context.newPage()
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 500)) })
    page.on('pageerror', (error) => pageErrors.push(String(error).slice(0, 500)))
    page.on('response', (response) => {
      const url = response.url()
      if (url.includes('/skills-studio/api/')) {
        apiLog.push({ method: response.request().method(), url: url.replace(/^https?:\/\/[^/]+/, ''), status: response.status() })
      }
    })
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(3500)
    await openSkillsSection(page)
    const root = page.locator('[role="dialog"] .dsm-root')
    await root.waitFor({ state: 'visible', timeout: 15000 })

    // Installed tab inventory
    const installedNames = await root.locator('[data-dsm="skill-row"]').evaluateAll(
      (elements) => elements.map((element) => element.getAttribute('data-skill')).filter(Boolean).sort(),
    )
    const expectedNames = ['e2e-alpha', 'e2e-beta', 'e2e-gamma', 'e2e-readonly', 'lib-update']
    const readonlyTags = await root.getByText('Read-only', { exact: true }).count()
    const editButtons = await root.locator('button[aria-label^="Edit "]').count()
    const deleteButtons = await root.locator('button[aria-label^="Delete "]').count()
    const stats0 = await root.locator('.dsm-stat-value').allInnerTexts()
    record('installed-inventory', { names: expectedNames, readonlyTags: 1, editButtons: 4, deleteButtons: 4 },
      { installedNames, readonlyTags, editButtons, deleteButtons },
      JSON.stringify(installedNames) === JSON.stringify(expectedNames) && readonlyTags === 1 && editButtons === 4 && deleteButtons === 4)
    record('stats-strip', { installed: '5', conflicts: '0' }, { stats: stats0 },
      stats0[0] === '5' && stats0[2] === '0')
    await shot(page, 'ui-regression-installed')

    // Stale save -> Reload from disk
    {
      await root.locator('button[aria-label="Edit e2e-alpha"]').click()
      await page.locator('#dsm-f-description').waitFor({ state: 'visible', timeout: 10000 })
      const updated = `---\nname: e2e-alpha\ndescription: ${JSON.stringify(ALPHA_UPDATED_DESCRIPTION)}\n---\n# E2E Alpha\n\nChanged on disk.\n`
      fs.writeFileSync(ALPHA_PATH, updated, 'utf8')
      const [response] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/skills-studio/api/save'), { timeout: 20000 }),
        root.locator('[data-dsm="save"]').click(),
      ])
      const reload = root.getByRole('button', { name: 'Reload from disk', exact: true })
      const reloadVisible = await reload.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)
      record('stale-save-offers-reload', { status: 422, reloadVisible }, { status: response.status(), reloadVisible },
        response.status() === 422 && reloadVisible)
      await shot(page, 'ui-regression-stale-reload')
      if (reloadVisible) {
        await reload.click()
        await page.waitForFunction(
          (desc) => document.querySelector('#dsm-f-description')?.value === desc,
          ALPHA_UPDATED_DESCRIPTION,
          { timeout: 10000 },
        ).catch(() => {})
        const value = await page.locator('#dsm-f-description').inputValue().catch(() => '')
        record('stale-reload-refreshes-draft', { description: ALPHA_UPDATED_DESCRIPTION }, { value },
          value === ALPHA_UPDATED_DESCRIPTION)
      }
      const cancel = root.locator('.dsm-editor-actions button').filter({ hasText: 'Cancel' })
      await cancel.first().click().catch(() => {})
      await page.waitForTimeout(600)
      fs.writeFileSync(ALPHA_PATH, ALPHA_ORIGINAL, 'utf8')
      await root.locator('[data-dsm="refresh"]').click().catch(() => {})
      await page.waitForTimeout(900)
    }

    // Focus restoration after cancelling a delete confirmation
    {
      await root.locator('button[aria-label="Delete e2e-beta"]').click()
      const confirm = root.locator('[data-dsm="skill-row"][data-skill="e2e-beta"] .dsm-confirm')
      await confirm.waitFor({ state: 'visible', timeout: 8000 })
      await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.waitForTimeout(300)
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null)
      record('delete-cancel-restores-focus', { focused: 'Delete e2e-beta' }, { focused },
        focused === 'Delete e2e-beta')
    }

    // Add and delete a skill through the editor
    {
      await root.locator('[data-dsm="add-skill"]').click()
      await page.locator('#dsm-f-name').waitFor({ state: 'visible', timeout: 10000 })
      await page.locator('#dsm-f-name').fill(ADDED)
      await page.locator('#dsm-f-description').fill('Skill created by the browser regression E2E.')
      await page.locator('#dsm-f-body').fill('# E2E Added\n\nCreated through the form.\n')
      await page.waitForTimeout(900)
      const [saveResponse] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/skills-studio/api/save'), { timeout: 20000 }),
        root.locator('[data-dsm="save"]').click(),
      ])
      await page.waitForTimeout(1200)
      const row = root.locator(`[data-dsm="skill-row"][data-skill="${ADDED}"]`)
      const created = (await row.count()) === 1
      const diskCreated = fs.existsSync(path.join(WRITABLE, ADDED, 'SKILL.md'))
      record('add-skill-through-form', { status: 200, row: true, disk: true },
        { status: saveResponse.status(), created, diskCreated },
        saveResponse.status() === 200 && created && diskCreated)
      if (created) {
        await row.locator(`button[aria-label="Delete ${ADDED}"]`).click()
        const confirmButton = root.locator(`button[aria-label="Confirm deleting ${ADDED}"]`)
        const [deleteResponse] = await Promise.all([
          page.waitForResponse((res) => res.url().includes('/skills-studio/api/delete'), { timeout: 20000 }),
          confirmButton.click(),
        ])
        await page.waitForTimeout(1200)
        const removed = (await root.locator(`[data-dsm="skill-row"][data-skill="${ADDED}"]`).count()) === 0
        record('delete-skill-through-form', { status: 200, rowGone: true, diskGone: true },
          { status: deleteResponse.status(), removed, diskGone: !fs.existsSync(path.join(WRITABLE, ADDED)) },
          deleteResponse.status() === 200 && removed && !fs.existsSync(path.join(WRITABLE, ADDED)))
      }
    }

    // Available tab: library + plugin catalog + search empty
    {
      await root.getByRole('tab', { name: 'Available' }).click()
      await page.waitForTimeout(1000)
      const card = root.locator('[data-dsm="library-card"][data-library="e2e-library"]')
      const libRows = await card.locator('[data-dsm="library-row"]').evaluateAll(
        (elements) => elements.map((element) => element.getAttribute('data-skill')).filter(Boolean).sort(),
      )
      const installLibNew = await card.locator('button[aria-label="Install lib-new"]').count()
      const updateLibUpdate = await card.locator('button[aria-label="Update lib-update"]').count()
      const catalogGroups = await root.locator('[data-dsm="catalog-group"]').count()
      const catalogText = catalogGroups > 0 ? await root.locator('[data-dsm="catalog-group"]').first().innerText() : ''
      record('available-library-and-plugins',
        { rows: ['lib-new', 'lib-update'], install: 1, update: 1, fromPlugins: true },
        { libRows, installLibNew, updateLibUpdate, catalogGroups, catalogText: catalogText.slice(0, 120) },
        JSON.stringify(libRows) === JSON.stringify(['lib-new', 'lib-update']) && installLibNew === 1 && updateLibUpdate === 1 && catalogGroups > 0 && catalogText.includes('From plugins'))
      const search = root.locator('[data-dsm="search"]')
      await search.fill('zzzz-no-such-skill')
      await page.waitForTimeout(400)
      const emptyText = await root.innerText()
      record('search-empty-state', { text: 'No skills match your search.' }, { found: emptyText.includes('No skills match your search.') },
        emptyText.includes('No skills match your search.'))
      await search.fill('')
      await page.waitForTimeout(400)
    }

    // Focus restoration after cancelling an update confirmation, then actually update + install
    {
      const updateRow = root.locator('[data-dsm="library-row"][data-skill="lib-update"]')
      await updateRow.locator('button[aria-label="Update lib-update"]').click()
      const confirm = updateRow.locator('.dsm-confirm')
      await confirm.waitFor({ state: 'visible', timeout: 8000 })
      await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.waitForTimeout(300)
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null)
      record('update-cancel-restores-focus', { focused: 'Update lib-update' }, { focused },
        focused === 'Update lib-update')
      await updateRow.locator('button[aria-label="Update lib-update"]').click()
      await confirm.waitFor({ state: 'visible', timeout: 8000 })
      const [updateResponse] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/skills-studio/api/install'), { timeout: 20000 }),
        confirm.getByRole('button', { name: 'Replace', exact: true }).click(),
      ])
      await page.waitForTimeout(1200)
      const updatedRow = root.locator('[data-dsm="library-row"][data-skill="lib-update"]')
      const updateGone = (await updatedRow.locator('button[aria-label="Update lib-update"]').count()) === 0
      record('update-installed-skill', { status: 200, updateButtonGone: true },
        { status: updateResponse.status(), updateGone, updatedText: (await updatedRow.innerText()).slice(0, 80) },
        updateResponse.status() === 200 && updateGone)
      await root.locator('[data-dsm="library-row"][data-skill="lib-new"] button[aria-label="Install lib-new"]').click()
      await page.waitForTimeout(1500)
      const newRow = root.locator('[data-dsm="library-row"][data-skill="lib-new"]')
      const installedText = await newRow.innerText()
      record('install-library-skill', { installed: true, disk: true },
        { text: installedText.slice(0, 80), disk: fs.existsSync(path.join(WRITABLE, 'lib-new', 'SKILL.md')) },
        /installed/i.test(installedText) && fs.existsSync(path.join(WRITABLE, 'lib-new', 'SKILL.md')))
      await shot(page, 'ui-regression-available')
    }

    if (EMPTY_URL) {
      const emptyContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
      const emptyPage = await emptyContext.newPage()
      const emptyPageErrors = []
      emptyPage.on('pageerror', (error) => emptyPageErrors.push(String(error).slice(0, 500)))
      await emptyPage.goto(EMPTY_URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await emptyPage.waitForTimeout(3500)
      await openSkillsSection(emptyPage)
      const emptyRoot = emptyPage.locator('[role="dialog"] .dsm-root')
      await emptyRoot.waitFor({ state: 'visible', timeout: 15000 })
      await emptyRoot.getByRole('tab', { name: 'Available' }).click()
      await emptyPage.waitForTimeout(1000)
      const emptySearch = emptyRoot.locator('[data-dsm="search"]')
      await emptySearch.fill('zzzz-no-such-skill')
      await emptyPage.waitForTimeout(500)
      const emptyText = await emptyRoot.innerText()
      const found = emptyText.includes('No skills match your search.')
      record('search-empty-without-libraries', { text: 'No skills match your search.' },
        { found, text: emptyText.slice(0, 160), pageErrors: emptyPageErrors },
        found && emptyPageErrors.length === 0)
      await emptyContext.close()
    }

    const unexpectedConsoleErrors = consoleErrors.filter((message) => !message.includes('status of 422'))
    record('no-console-errors', { consoleErrors: 0, pageErrors: 0 },
      { consoleErrors, unexpectedConsoleErrors, pageErrors },
      unexpectedConsoleErrors.length === 0 && pageErrors.length === 0)
  } catch (error) {
    record('harness-completed', true, { error: String(error?.stack || error).slice(0, 1200) }, false)
  } finally {
    if (browserRef) await browserRef.close().catch(() => {})
  }
  const passed = results.filter((result) => result.pass).length
  const report = {
    tool: 'e2e-ui-regression.cjs',
    startedAt,
    url: URL.replace(/token=[^&]+/, 'token=...'),
    summary: { total: results.length, passed, failed: results.length - passed },
    results,
    consoleErrors,
    pageErrors,
    apiLog,
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log(`\n${results.length} UI assertions: ${passed} passed, ${results.length - passed} failed -> ${OUT}`)
  process.exit(results.length > 0 && passed === results.length ? 0 : 1)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
