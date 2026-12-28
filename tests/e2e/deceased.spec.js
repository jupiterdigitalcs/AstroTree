import { test, expect, asPremium, openSheet, visible } from './fixtures.js'

/**
 * Deceased switch: saved with the chart, and leaves the person out of
 * The Current while keeping them on the tree.
 */
test('marking someone deceased removes them from The Current only', async ({ page }) => {
  await asPremium(page)
  const sent = []
  await page.route('**/api/current', async (route) => {
    const { members } = route.request().postDataJSON()
    sent.push(members.map(m => m.name))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        date: '2026-12-28',
        memberTransits: {},
        groupAnalysis: {
          dominantPlanet: null, sharedStorms: [], natalTargets: [], rareTransits: [],
          exactTransits: [], mostActive: [], quietMembers: [], quickHits: [], babyMoods: [], memberAges: {},
          mood: { expansion: 0, pressure: 0, applying: 0, separating: 0, retrograde: 0, total: 0 },
        },
      }),
    })
  })

  await page.goto('/')
  await page.locator('.cosmic-onboarding').getByRole('button', { name: /the andersons/i }).click()
  await expect(page.locator('.astro-node').first()).toBeVisible({ timeout: 10_000 })
  const treeCount = await page.locator('.astro-node').count()

  const nav = page.locator('.cosmic-bottom-nav')
  await nav.getByRole('button', { name: /family|people|members|add/i }).first().click()
  const sheet = openSheet(page)
  const pill = sheet.locator('.member-pill').first()
  await pill.click()

  const toggle = sheet.getByRole('switch', { name: 'Deceased' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  const name = await sheet.locator('.name-date-row input').first().inputValue()
  if (process.env.SHOT_DIR) {
    await toggle.scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.SHOT_DIR}/toggle.png` })
  }

  await sheet.locator('.cosmic-bottom-sheet-close').click()
  await nav.getByRole('button', { name: /insights/i }).click()
  await visible(page, '.insights-panel').getByRole('button', { name: /current/i }).first().click()

  await expect(visible(page, '.current-living-note')).toBeVisible()
  expect(sent.at(-1)).toHaveLength(treeCount - 1)
  expect(sent.at(-1)).not.toContain(name)
  expect(await page.locator('.astro-node').count()).toBe(treeCount)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/current.png` })
})

test('someone born over 100 years ago starts as deceased and can be switched off', async ({ page }) => {
  await page.goto('/')
  const onboarding = page.locator('.cosmic-onboarding')
  await onboarding.getByPlaceholder('e.g. Alex Rivera').fill('Great Gran')
  await onboarding.getByPlaceholder('MM').fill('06')
  await onboarding.getByPlaceholder('DD').fill('15')
  await onboarding.getByPlaceholder('YYYY').fill('1905')
  await onboarding.getByRole('button', { name: /^start .*chart/i }).click()

  const sheet = openSheet(page)
  await sheet.locator('.member-pill').first().click()
  const toggle = sheet.getByRole('switch', { name: 'Deceased' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.locator('.deceased-hint')).toContainText('Assumed from age')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/assumed.png` })

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
})
