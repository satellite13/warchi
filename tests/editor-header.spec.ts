import { expect, test, type Page } from '@playwright/test'

// No account or API required: E2E_SEED_SKIP=true npx playwright test editor-header --project=chromium --no-deps
test.use({ storageState: { cookies: [], origins: [] } })

async function resize(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 })
  await page.evaluate(async () => {
    await document.fonts.ready
    // Let ResizeObserver and the resulting Vue render both finish.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

for (const mode of ['model', 'notation', 'canvas', 'spectators']) {
  test(`${mode}: toolbar hugs its buttons and grows back without collisions`, async ({ page }) => {
    await page.goto(`/tests/fixtures/editor-header.html?${mode}`)
    const toolbar = page.getByRole('toolbar')
    await toolbar.waitFor()
    const counts = new Map<number, number>()
    for (const width of [
      1728, 1440, 1220, 1100, 1099, 864, 768, 640, 480, 640, 864, 1099, 1100, 1220, 1440, 1728,
    ]) {
      await resize(page, width)
      const metrics = await toolbar.evaluate(el => {
        const buttons = el.querySelectorAll('button.icon-toolbar__btn')
        const edge = buttons[buttons.length - 1].getBoundingClientRect().right
        const bar = el.getBoundingClientRect()
        const slot = el.closest('.deh__toolbar')!.getBoundingClientRect()
        return {
          count: buttons.length,
          trailing: Math.round(bar.right - edge),
          fits: bar.left >= slot.left - 1 && bar.right <= slot.right + 1,
        }
      })
      expect(metrics.trailing, `last button at ${width}`).toBeGreaterThanOrEqual(0)
      expect(metrics.trailing, `empty background at ${width}`).toBeLessThan(12)
      expect(metrics.fits, `toolbar at ${width}`).toBe(true)
      if (counts.has(width)) expect(metrics.count).toBe(counts.get(width))
      counts.set(width, metrics.count)
      if (mode === 'notation' && width >= 768) {
        const title = await page.locator('.notation-header__title').boundingBox()
        expect(title?.width, `readable notation title at ${width}`).toBeGreaterThan(40)
      }
      if (mode === 'model' || mode === 'spectators') {
        await expect(page.locator('.version-switch__trigger')).toBeInViewport({ ratio: 1 })
        await expect(toolbar.locator('button:has(img[src$="/save.svg"])')).toBeVisible()
      }
    }
    expect(counts.get(1728)!).toBeGreaterThan(counts.get(480)!)
    expect(counts.get(1100)!).toBeGreaterThanOrEqual(counts.get(1099)!)
  })
}

for (const mode of ['model', 'notation']) {
  test(`${mode}: toolbar tracks the actual canvas as side panels move`, async ({ page }) => {
    await page.addInitScript(() => {
      window.addEventListener('error', event => {
        if (event.message.includes('ResizeObserver'))
          document.body.dataset.resizeError = event.message
      })
    })
    await page.goto(`/tests/fixtures/editor-header.html?${mode}`)
    const toolbar = page.getByRole('toolbar')
    await toolbar.waitFor()
    const checkCenter = async () => {
      await expect
        .poll(() =>
          toolbar.evaluate(el => {
            const bar = el.getBoundingClientRect()
            const canvas = document.querySelector('#canvas')!.getBoundingClientRect()
            return Math.abs(bar.left + bar.width / 2 - canvas.left - canvas.width / 2)
          })
        )
        .toBeLessThan(1)
    }
    await resize(page, 1440)
    await checkCenter()
    const initialWidth = (await page.locator('#canvas').boundingBox())!.width
    const handle = await page.locator('.rpl__side-resizer--left').boundingBox()
    await page.mouse.move(handle!.x + 4, handle!.y + 100)
    await page.mouse.down()
    await page.mouse.move(handle!.x + 104, handle!.y + 100)
    await page.mouse.up()
    await expect(page.locator('#canvas')).toHaveCSS('width', `${initialWidth - 100}px`)
    await checkCenter()
    for (const side of ['left', 'right', 'left', 'right']) {
      await page.locator(`.rpl__collapse-btn--${side}`).click()
      await checkCenter()
    }
    await resize(page, 864)
    await checkCenter()
    await resize(page, 1728)
    await checkCenter()
    await resize(page, 1100)
    await page.locator('.rpl__collapse-btn--left').click()
    await checkCenter()
    expect(await page.locator('body').getAttribute('data-resize-error')).toBeNull()
  })
}

for (const [mode, label] of [
  ['model', 'Черновик синхронизирован'],
  ['local-draft', 'Черновик сохранён только локально'],
] as const) {
  test(`${mode}: draft status is an icon with a tooltip, never a label`, async ({ page }) => {
    await page.goto(`/tests/fixtures/editor-header.html?${mode}`)
    const status = page.getByRole('status', { name: label })
    for (const width of [1728, 480]) {
      await resize(page, width)
      await expect(status).toBeVisible()
      await expect(status).toHaveText('')
      expect(await status.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(24)
      await status.hover()
      await expect(page.getByRole('tooltip')).toHaveText(label)
      await page.mouse.move(0, 0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
    }
  })
}

test('diagram version stays at the right edge after shrinking and expanding', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?model')
  for (const width of [1728, 864, 480, 1440]) {
    await resize(page, width)
    const gap = await page.locator('.version-switch__trigger').evaluate(el => {
      const header = el.closest('.deh')!
      const draft = header.querySelector('.model-header__sync')
      const headerRight = header.getBoundingClientRect().right
      const versionRight = el.getBoundingClientRect().right
      return {
        fromHeader: headerRight - versionRight,
        beforeDraft: draft
          ? draft.getBoundingClientRect().left - versionRight
          : Number.NaN,
      }
    })
    expect(gap.fromHeader).toBeGreaterThanOrEqual(0)
    expect(gap.beforeDraft, `version then draft at ${width}`).toBeGreaterThanOrEqual(-1)
    expect(gap.beforeDraft, `no gap before draft at ${width}`).toBeLessThanOrEqual(12)
  }
})

test('draft status stays at the right edge when the window grows', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?model')
  const status = page.getByRole('status', { name: 'Черновик синхронизирован' })
  const gaps: number[] = []
  for (const width of [864, 1440, 1728]) {
    await resize(page, width)
    const gap = await status.evaluate(el => {
      const header = el.closest('.deh')!
      const cluster = el.closest('.deh__center-extra')!
      return {
        fromHeader: header.getBoundingClientRect().right - cluster.getBoundingClientRect().right,
        inCluster: el.getBoundingClientRect().right <= cluster.getBoundingClientRect().right + 1,
      }
    })
    expect(gap.inCluster, `draft inside cluster at ${width}`).toBe(true)
    expect(gap.fromHeader, `cluster at ${width}`).toBeGreaterThanOrEqual(0)
    expect(gap.fromHeader, `cluster at ${width}`).toBeLessThanOrEqual(12)
    gaps.push(gap.fromHeader)
  }
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(2)
})

test('editor keeps spectator avatars visible in the right cluster', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?spectators')
  for (const width of [1728, 1440, 864, 480]) {
    await resize(page, width)
    const avatars = page.locator('.model-header__spectator-avatar')
    await expect(avatars.first()).toBeVisible()
    const box = await avatars.first().boundingBox()
    const header = await page.locator('.deh').boundingBox()
    expect(box, `avatar at ${width}`).toBeTruthy()
    expect(box!.x + box!.width, `avatar clipped at ${width}`).toBeLessThanOrEqual(header!.x + header!.width + 1)
    expect(box!.x, `avatar off-screen at ${width}`).toBeGreaterThanOrEqual(header!.x)
    await expect(avatars.first()).toBeInViewport({ ratio: 1 })
  }
})

test('viewer keeps the editing holder avatar visible', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?watching')
  for (const width of [1728, 864, 480]) {
    await resize(page, width)
    const holder = page.locator('.model-header__spectator-avatar--holder')
    await expect(holder).toBeVisible()
    await expect(holder).toHaveAttribute('title', /Иван Иванов/)
    await expect(holder).toBeInViewport({ ratio: 1 })
    const box = await holder.boundingBox()
    const header = await page.locator('.deh').boundingBox()
    expect(box!.x + box!.width).toBeLessThanOrEqual(header!.x + header!.width + 1)
  }
})

test('diagram version menu is clickable even with a long notation name', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?model')
  for (const width of [1440, 864, 480]) {
    await resize(page, width)
    await page.locator('.version-switch__trigger').click({ timeout: 2000 })
    await page.locator('.version-switch__item').last().click({ timeout: 2000 })
    await expect(page.locator('body')).toHaveAttribute('data-version', 'b')
  }
})

test('view only stays with the version at the right edge when the window grows', async ({
  page,
}) => {
  await page.goto('/tests/fixtures/editor-header.html?viewer')
  const eye = page.locator('.model-header__readonly-indicator')
  const gaps: number[] = []
  for (const width of [864, 1440, 1728]) {
    await resize(page, width)
    const gap = await eye.evaluate(el => {
      const header = el.closest('.deh')!
      const version = header.querySelector('.version-switch__trigger')!
      return {
        fromHeader: header.getBoundingClientRect().right - el.getBoundingClientRect().right,
        afterVersion: el.getBoundingClientRect().left - version.getBoundingClientRect().right,
      }
    })
    expect(gap.afterVersion, `version then view-only at ${width}`).toBeGreaterThanOrEqual(-1)
    expect(gap.afterVersion, `no gap after version at ${width}`).toBeLessThanOrEqual(12)
    expect(gap.fromHeader, `view-only at ${width}`).toBeLessThanOrEqual(12)
    gaps.push(gap.fromHeader)
  }
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(8)
})

test('view only retains its accessible name when reduced to an eye', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?viewer')
  const eye = page.locator('.model-header__readonly-indicator')
  await resize(page, 864)
  await expect(eye).toHaveAccessibleName('Только просмотр')
  expect(await eye.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(32)
  await expect(page.getByRole('toolbar').locator('button:disabled')).toHaveCount(0)
  await resize(page, 1728)
  await expect(eye.locator('.model-header__readonly-text')).toBeVisible()
})

test('compact lock status keeps the version, retry and reload available', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?locked')
  await resize(page, 480)
  await expect(page.locator('.lock-reload-btn')).toHaveAccessibleName('Загрузить с сервера')
  await page.locator('.lock-reload-btn').click()
  await page.locator('.lock-retry-btn').click()
  await expect(page.locator('.version-switch__trigger')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.model-header__sync')).toHaveAccessibleName('Переподключение')
  expect(await page.locator('.deh').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(480)
})

test('narrow toolbar keeps history before discard and exposes the original wiki action', async ({
  page,
}) => {
  await page.goto('/tests/fixtures/editor-header.html?model')
  await resize(page, 640)
  const toolbar = page.getByRole('toolbar')
  await expect(toolbar.locator('button:has(img[src$="/undo.svg"])')).toBeVisible()
  await expect(toolbar.locator('button:has(img[src$="/redo.svg"])')).toBeVisible()
  await expect(toolbar.locator('button:has(img[src$="/close.svg"])')).toHaveCount(0)
  const more = toolbar.getByLabel('Ещё')
  await more.click()
  await page.keyboard.press('Escape')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await page.getByRole('menuitem').filter({ hasText: 'Страница в Wiki' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-action', 'open-model-doc')
})

test('settings yield to save and history but remain usable inside More', async ({ page }) => {
  await page.goto('/tests/fixtures/editor-header.html?model')
  await resize(page, 480)
  const toolbar = page.getByRole('toolbar')
  await toolbar.getByLabel('Ещё').click()
  const settings = toolbar.getByRole('menu').locator('.diagram-canvas-settings__toggle')
  await settings.click({ timeout: 1500 })
  await toolbar.locator('.diagram-canvas-settings__item').first().click()
  await expect(page.locator('body')).toHaveAttribute('data-action', 'toggle-grid')
})
