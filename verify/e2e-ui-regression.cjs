#!/usr/bin/env node
/**
 * Browser regression E2E for the current dsh-skills-studio client.
 *
 * Drives a scratch DSH web instance (real Settings > Skills page) with a small
 * fixture under --writable and its read-only/custom root:
 *   writable: e2e-alpha (bundle, whenToUse, resource), e2e-beta (flat),
 *             e2e-gamma (bundle + references/doc.md), e2e-broken.md (invalid
 *             frontmatter), lib-update (outdated bundle)
 *   read-only: e2e-readonly (bundle with whenToUse), e2e-alpha (duplicate name,
 *              shadowed by the lower-rank copy)
 *   library e2e-library: lib-new (bundle + references/notes.md + whenToUse),
 *             lib-update (new body + references/notes.md), lib-bad (invalid)
 * Verifies the read-only/invalid viewer, resolution badges and filters, sort,
 * search over whenToUse and root labels, bundle preflight, resource authoring,
 * trash/restore, update diff preview, Update all and selected installs through
 * install-batch, stale-save Reload from disk, focus restoration, search-empty,
 * and console cleanliness.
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
    const expectedNames = ['e2e-alpha', 'e2e-alpha', 'e2e-beta', 'e2e-broken', 'e2e-gamma', 'e2e-readonly', 'lib-update']
    const readonlyTags = await root.getByText('Read-only', { exact: true }).count()
    const editButtons = await root.locator('button[aria-label^="Edit "]').count()
    const deleteButtons = await root.locator('button[aria-label^="Delete "]').count()
    const viewButtons = await root.locator('button[aria-label^="View "]').count()
    const shadowedRows = await root.locator('[data-dsm="skill-row"][data-shadowed="true"]').count()
    const invalidRows = await root.locator('[data-dsm="skill-row"].dsm-row--invalid').count()
    const stats0 = await root.locator('.dsm-stat-value').allInnerTexts()
    record('installed-inventory', { names: expectedNames, readonlyTags: 2, editButtons: 5, deleteButtons: 6, viewButtons: 7, shadowedRows: 1, invalidRows: 1 },
      { installedNames, readonlyTags, editButtons, deleteButtons, viewButtons, shadowedRows, invalidRows },
      JSON.stringify(installedNames) === JSON.stringify(expectedNames) && readonlyTags === 2 && editButtons === 5 && deleteButtons === 6 && viewButtons === 7 && shadowedRows === 1 && invalidRows === 1)
    record('stats-strip', { installed: '7', available: '5', conflicts: '1' }, { stats: stats0 },
      stats0[0] === '7' && stats0[1] === '5' && stats0[2] === '1')
    await shot(page, 'ui-regression-installed')

    // Read-only viewer: valid read-only skill and invalid installed entry
    {
      const readonlyRow = root.locator('[data-dsm="skill-row"][data-skill="e2e-readonly"]')
      await readonlyRow.locator('button[aria-label="View e2e-readonly"]').click()
      const viewer = root.locator('[data-dsm="skill-viewer"]')
      await viewer.waitFor({ state: 'visible', timeout: 10000 })
      await page.waitForFunction(() => {
        const node = document.querySelector('[data-dsm="skill-viewer"]')
        return Boolean(node && !node.innerText.includes('Reading this skill'))
      }, undefined, { timeout: 10000 }).catch(() => {})
      const validText = await viewer.innerText()
      const validLower = validText.toLowerCase()
      const validViewerOk = validLower.includes('skill details') && validLower.includes('instructions') && validText.includes('Read-only view') && validLower.includes('when reviewing read-only skills')
      await shot(page, 'ui-regression-viewer')
      await viewer.getByRole('button', { name: 'Close', exact: true }).click()
      await page.waitForTimeout(300)
      const brokenRow = root.locator('[data-dsm="skill-row"][data-skill="e2e-broken"]')
      await brokenRow.locator('button[aria-label="View e2e-broken"]').click()
      await viewer.waitFor({ state: 'visible', timeout: 10000 })
      await page.waitForFunction(() => {
        const node = document.querySelector('[data-dsm="skill-viewer"]')
        return Boolean(node && !node.innerText.includes('Reading this skill'))
      }, undefined, { timeout: 10000 }).catch(() => {})
      const invalidText = await viewer.innerText()
      const invalidViewerOk = invalidText.includes('validation errors') && invalidText.includes('Errors')
      await viewer.getByRole('button', { name: 'Close', exact: true }).click()
      await page.waitForTimeout(300)
      record('read-only-viewer', { valid: true, invalid: true }, { validViewerOk, invalidViewerOk, validSample: validText.slice(0, 120), invalidSample: invalidText.slice(0, 120) }, validViewerOk && invalidViewerOk)
    }

    // Filters, sort, and search over whenToUse and root labels
    {
      const filter = root.locator('[data-dsm="filter"]')
      const filterOptions = await filter.locator('option').allInnerTexts()
      await filter.selectOption('shadowed')
      await page.waitForTimeout(400)
      const shadowed = await root.locator('[data-dsm="skill-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await filter.selectOption('invalid')
      await page.waitForTimeout(400)
      const invalid = await root.locator('[data-dsm="skill-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await filter.selectOption('writable')
      await page.waitForTimeout(400)
      const writableCount = await root.locator('[data-dsm="skill-row"]').count()
      await filter.selectOption('all')
      await page.waitForTimeout(300)
      const rootFilter = root.locator('[data-dsm="root-filter"]')
      await rootFilter.selectOption('custom-1')
      await page.waitForTimeout(400)
      const rootRows = await root.locator('[data-dsm="skill-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await rootFilter.selectOption('all')
      await page.waitForTimeout(300)
      const search = root.locator('[data-dsm="search"]')
      await search.fill('shipping')
      await page.waitForTimeout(400)
      const whenRows = await root.locator('[data-dsm="skill-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await search.fill('readonly-skills')
      await page.waitForTimeout(400)
      const rootLabelRows = await root.locator('[data-dsm="skill-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await search.fill('')
      await page.waitForTimeout(300)
      await root.locator('[data-dsm="sort"]').selectOption('updated')
      await page.waitForTimeout(300)
      const sortedCount = await root.locator('[data-dsm="skill-row"]').count()
      await root.locator('[data-dsm="sort"]').selectOption('name')
      await page.waitForTimeout(300)
      const filtersOk = JSON.stringify(filterOptions) === JSON.stringify(['All', 'Shadowed', 'Invalid', 'Writable'])
        && JSON.stringify(shadowed) === JSON.stringify(['e2e-alpha'])
        && JSON.stringify(invalid) === JSON.stringify(['e2e-broken'])
        && writableCount === 5
        && JSON.stringify(rootRows.slice().sort()) === JSON.stringify(['e2e-alpha', 'e2e-readonly'])
        && JSON.stringify(whenRows) === JSON.stringify(['e2e-alpha'])
        && JSON.stringify(rootLabelRows.slice().sort()) === JSON.stringify(['e2e-alpha', 'e2e-readonly'])
        && sortedCount === 7
      record('installed-filters-sort-search', { filterOptions: ['All', 'Shadowed', 'Invalid', 'Writable'], shadowed: ['e2e-alpha'], invalid: ['e2e-broken'], writable: 5, rootRows: 2, whenRows: ['e2e-alpha'], rootLabelRows: 2, sorted: 7 },
        { filterOptions, shadowed, invalid, writableCount, rootRows, whenRows, rootLabelRows, sortedCount }, filtersOk)
    }

    // Bundle resources panel: read, save, create, delete
    {
      const gammaRow = root.locator('[data-dsm="skill-row"][data-skill="e2e-gamma"]')
      await gammaRow.locator('button[aria-label="Edit e2e-gamma"]').click()
      const panel = root.locator('[data-dsm="resources-panel"]')
      await panel.waitFor({ state: 'visible', timeout: 10000 })
      const panelText = await panel.innerText()
      await panel.getByRole('button', { name: /references\/doc\.md/ }).click()
      const content = root.locator('[data-dsm="resource-content"]')
      await content.waitFor({ state: 'visible', timeout: 10000 })
      const before = await content.inputValue()
      await content.fill(before + '\nSaved by the browser regression E2E.\n')
      await root.locator('[data-dsm="resource-save"]').click()
      await page.waitForTimeout(1200)
      const docText = fs.readFileSync(path.join(WRITABLE, 'e2e-gamma', 'references', 'doc.md'), 'utf8')
      await panel.locator('#dsm-new-resource').fill('references/new.md')
      await panel.getByRole('button', { name: 'Create', exact: true }).click()
      await page.waitForTimeout(400)
      await content.fill('# New resource\n\nCreated by the browser regression E2E.\n')
      await root.locator('[data-dsm="resource-save"]').click()
      await page.waitForTimeout(1200)
      const newPath = path.join(WRITABLE, 'e2e-gamma', 'references', 'new.md')
      const createdOnDisk = fs.existsSync(newPath)
      await shot(page, 'ui-regression-resources')
      await panel.getByRole('button', { name: 'Delete resource', exact: true }).click()
      await page.waitForTimeout(300)
      await panel.getByRole('button', { name: 'Delete resource', exact: true }).click()
      await page.waitForTimeout(1000)
      const deletedOnDisk = !fs.existsSync(newPath)
      record('resources-panel-save-create-delete', { listed: true, saved: true, created: true, deleted: true },
        { listed: panelText.includes('references/doc.md'), saved: docText.includes('Saved by the browser regression E2E.'), createdOnDisk, deletedOnDisk },
        panelText.includes('references/doc.md') && docText.includes('Saved by the browser regression E2E.') && createdOnDisk && deletedOnDisk)
      await root.locator('[data-dsm="editor"]').getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.waitForTimeout(500)
    }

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
      const trash = root.locator('[data-dsm="trash-card"]')
      const trashVisible = await trash.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)
      if (trashVisible) {
        await trash.getByRole('button', { name: /Show trash/ }).click()
        await page.waitForTimeout(300)
        const item = root.locator('[data-dsm="trash-item"]').filter({ hasText: ADDED }).first()
        await item.waitFor({ state: 'visible', timeout: 5000 })
        await shot(page, 'ui-regression-trash')
        await item.getByRole('button', { name: 'Restore ' + ADDED }).click()
        await page.waitForTimeout(1200)
        const rowBack = (await root.locator('[data-dsm="skill-row"][data-skill="' + ADDED + '"]').count()) === 1
        const diskBack = fs.existsSync(path.join(WRITABLE, ADDED, 'SKILL.md'))
        record('trash-restore-deleted-skill', { trashVisible: true, rowBack: true, diskBack: true }, { trashVisible, rowBack, diskBack },
          trashVisible && rowBack && diskBack)
      } else {
        record('trash-restore-deleted-skill', { trashVisible: true, rowBack: true, diskBack: true }, { trashVisible }, false)
      }
    }

    // Available tab: library + invalid row + plugin catalog + filters + search
    {
      await root.getByRole('tab', { name: 'Available' }).click()
      await page.waitForTimeout(1000)
      const card = root.locator('[data-dsm="library-card"][data-library="e2e-library"]')
      const libRows = await card.locator('[data-dsm="library-row"]').evaluateAll(
        (elements) => elements.map((element) => element.getAttribute('data-skill')).filter(Boolean).sort(),
      )
      const installLibNew = await card.locator('button[aria-label="Install lib-new"]').count()
      const updateLibUpdate = await card.locator('button[aria-label="Update lib-update"]').count()
      const invalidRow = card.locator('[data-dsm="library-row"][data-status="invalid"]')
      const invalidCount = await invalidRow.count()
      const invalidText = invalidCount > 0 ? await invalidRow.first().innerText() : ''
      const invalidInstall = await card.locator('button[aria-label="Install lib-bad"]').count()
      const invalidCheckbox = invalidCount > 0 ? await invalidRow.first().locator('input[type="checkbox"]').count() : -1
      const catalogGroups = await root.locator('[data-dsm="catalog-group"]').count()
      const catalogText = catalogGroups > 0 ? await root.locator('[data-dsm="catalog-group"]').first().innerText() : ''
      record('available-library-and-plugins',
        { rows: ['lib-bad', 'lib-new', 'lib-update'], install: 1, update: 1, invalid: 1, invalidInstall: 0, fromPlugins: true },
        { libRows, installLibNew, updateLibUpdate, invalidCount, invalidText: invalidText.slice(0, 80), invalidInstall, invalidCheckbox, catalogGroups, catalogText: catalogText.slice(0, 120) },
        JSON.stringify(libRows) === JSON.stringify(['lib-bad', 'lib-new', 'lib-update']) && installLibNew === 1 && updateLibUpdate === 1 && invalidCount === 1 && invalidText.toLowerCase().includes('invalid') && invalidInstall === 0 && invalidCheckbox === 0 && catalogGroups > 0 && catalogText.includes('From plugins'))

      const details = card.locator('[data-dsm="library-row"][data-skill="lib-new"] details[data-dsm="bundle-details"]')
      const detailsVisible = (await details.count()) === 1
      let detailsText = ''
      if (detailsVisible) {
        await details.locator('summary').click()
        await page.waitForTimeout(200)
        detailsText = await details.innerText()
      }
      record('bundle-contents-preflight', { listed: true, resource: true, trustNote: true },
        { detailsVisible, sample: detailsText.slice(0, 140) },
        detailsVisible && detailsText.includes('references/notes.md') && detailsText.includes('Bundle contents') && detailsText.includes('Only regular files'))
      await shot(page, 'ui-regression-bundle-details')

      const availFilter = root.locator('[data-dsm="avail-filter"]')
      await availFilter.selectOption('updates')
      await page.waitForTimeout(400)
      const updateRows = await root.locator('[data-dsm="library-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await availFilter.selectOption('invalid')
      await page.waitForTimeout(400)
      const invalidFilterRows = await root.locator('[data-dsm="library-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await availFilter.selectOption('installable')
      await page.waitForTimeout(400)
      const installableRows = await root.locator('[data-dsm="library-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      await availFilter.selectOption('all')
      await page.waitForTimeout(300)
      const libraryFilter = root.locator('[data-dsm="library-filter"]')
      const libraryFilterCount = await libraryFilter.count()
      if (libraryFilterCount > 0) await libraryFilter.selectOption('e2e-library')
      await page.waitForTimeout(300)
      const filteredRows = await root.locator('[data-dsm="library-row"]').count()
      record('available-filters', { updates: ['lib-update'], invalid: ['lib-bad'], installable: ['lib-new'], libraryFilter: true, rows: 3 },
        { updateRows, invalidFilterRows, installableRows, libraryFilterCount, filteredRows },
        JSON.stringify(updateRows) === JSON.stringify(['lib-update']) && JSON.stringify(invalidFilterRows) === JSON.stringify(['lib-bad']) && JSON.stringify(installableRows) === JSON.stringify(['lib-new']) && libraryFilterCount === 1 && filteredRows === 3)

      const search = root.locator('[data-dsm="search"]')
      await search.fill('installing from')
      await page.waitForTimeout(400)
      const whenRows = await root.locator('[data-dsm="library-row"]').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-skill')))
      record('available-search-when-to-use', { rows: ['lib-new'] }, { rows: whenRows }, JSON.stringify(whenRows) === JSON.stringify(['lib-new']))
      await search.fill('zzzz-no-such-skill')
      await page.waitForTimeout(400)
      const emptyText = await root.innerText()
      record('search-empty-state', { text: 'No skills match your search.' }, { found: emptyText.includes('No skills match your search.') },
        emptyText.includes('No skills match your search.'))
      await search.fill('')
      await page.waitForTimeout(400)
    }

    // Update diff preview, cancel focus restore, Update all, then selected install
    {
      const updateRow = root.locator('[data-dsm="library-row"][data-skill="lib-update"]')
      await updateRow.locator('button[aria-label="Update lib-update"]').click()
      const confirm = updateRow.locator('.dsm-confirm')
      await confirm.waitFor({ state: 'visible', timeout: 8000 })
      const diff = root.locator('[data-dsm="update-diff"]')
      await diff.waitFor({ state: 'visible', timeout: 10000 })
      await page.waitForFunction(() => {
        const node = document.querySelector('[data-dsm="update-diff"]')
        return Boolean(node && !node.innerText.includes('Loading'))
      }, undefined, { timeout: 8000 }).catch(() => {})
      await page.waitForTimeout(600)
      const diffText = await diff.innerText()
      record('update-diff-preview', { title: true, newBody: true, resourceChanges: true },
        { sample: diffText.slice(0, 200) },
        diffText.includes('Changes in this update') && diffText.includes('# Lib Update') && diffText.includes('New body.') && diffText.includes('Resource changes') && diffText.includes('references/notes.md'))
      await shot(page, 'ui-regression-update-diff')
      await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.waitForTimeout(300)
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null)
      record('update-cancel-restores-focus', { focused: 'Update lib-update' }, { focused },
        focused === 'Update lib-update')
      const card = root.locator('[data-dsm="library-card"][data-library="e2e-library"]')
      const updateAll = card.getByRole('button', { name: 'Update all (1)', exact: true })
      const [updateResponse] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/skills-studio/api/install-batch'), { timeout: 20000 }),
        updateAll.click(),
      ])
      await page.waitForTimeout(1400)
      const updatedRow = root.locator('[data-dsm="library-row"][data-skill="lib-update"]')
      const updateGone = (await updatedRow.locator('button[aria-label="Update lib-update"]').count()) === 0
      const bulkResult = await card.locator('[data-dsm="bulk-result"]').innerText().catch(() => '')
      record('update-installed-skill', { status: 200, updateButtonGone: true, batch: true },
        { status: updateResponse.status(), updateGone, bulkResult: bulkResult.slice(0, 100) },
        updateResponse.status() === 200 && updateGone && bulkResult.includes('Installed 1 of 1'))
      const newRow = root.locator('[data-dsm="library-row"][data-skill="lib-new"]')
      await newRow.locator('input[type="checkbox"]').check()
      const [installResponse] = await Promise.all([
        page.waitForResponse((res) => res.url().includes('/skills-studio/api/install-batch'), { timeout: 20000 }),
        root.getByRole('button', { name: 'Install selected (1)', exact: true }).click(),
      ])
      await page.waitForTimeout(1400)
      const installedText = await newRow.innerText()
      const newBulkResult = await card.locator('[data-dsm="bulk-result"]').innerText().catch(() => '')
      record('install-library-skill', { status: 200, installed: true, disk: true, batch: true },
        { status: installResponse.status(), text: installedText.slice(0, 80), bulk: newBulkResult.slice(0, 80), disk: fs.existsSync(path.join(WRITABLE, 'lib-new', 'SKILL.md')) },
        installResponse.status() === 200 && /installed/i.test(installedText) && fs.existsSync(path.join(WRITABLE, 'lib-new', 'SKILL.md')))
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
