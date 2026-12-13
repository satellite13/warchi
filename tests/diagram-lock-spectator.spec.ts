import { test, expect, type Page } from '@playwright/test'
import { apiJson, currentUser, ensureUser, loginViaUi } from './helpers/e2eApi'
import type { ModelEditorState, EditorDiagram } from '../src/features/models/types'
import {
  cleanupDiagramLockFixture,
  createSharedDiagramFixture,
  expectForeignLockPip,
  expectOwnLockPip,
  holdDiagramLockAcrossBlur,
  openDiagramByName,
  openModelEditor,
  type DiagramLockFixture,
} from './helpers/diagramLockFixture'

// Dedicated users: the shared auth.setup user can be logged out by parallel logout.spec.
const OWNER_EMAIL = process.env.E2E_LOCK_OWNER_EMAIL || 'e2e-lock-owner@warchi.dev'
const OWNER_PASSWORD = process.env.E2E_LOCK_OWNER_PASSWORD || 'e2eTest123!'
const COLLAB_EMAIL = process.env.E2E_COLLAB_EMAIL || 'e2e-collab@warchi.dev'
const COLLAB_PASSWORD = process.env.E2E_COLLAB_PASSWORD || 'e2eTest123!'

// Do not reuse the shared authenticated storageState from auth.setup.
test.use({ storageState: { cookies: [], origins: [] } })

// Exercise the real editor mutation, transport, DB and Papirus renderer without depending
// on a specific notation's palette or adding test-only globals to the application.
async function canvas(
  page: Page,
  action: 'create' | 'move' | 'clear' | 'undo' | 'inspect' | 'save' | 'private',
  fixture: DiagramLockFixture,
  size = 2
) {
  return page.evaluate(
    async ({ action, fixture, size }) => {
      type Editor = {
        state: ModelEditorState
        activeDiagram: EditorDiagram
        isDiagramReadOnly: boolean
        hasUnsavedChanges: boolean
        setDiagramAttrs: (attrs: EditorDiagram['parsedAttrs']) => void
        saveChanges: () => Promise<boolean>
        diagramCanvasRef: { undo: () => void }
        historyPersist: { runWithoutCanvasPersist: (fn: () => void) => void }
        executeDiagramHistoryCommand: (command: { execute: () => void; undo: () => void }) => void
        diagramRenderer: {
          getNode: (id: string) => { label?: { text: string }; x: number } | undefined
          getEdge: (id: string) => unknown
        }
      }
      type Instance = { parent?: Instance; setupState?: Editor }
      const el = document.querySelector('.diagram-canvas') as Element & {
        __vueParentComponent: Instance
      }
      let component: Instance | undefined = el?.__vueParentComponent
      while (component && !component.setupState?.setDiagramAttrs) component = component.parent
      const editor = component?.setupState
      if (!editor?.diagramRenderer || !editor.activeDiagram) return null
      const { modelId, nodeTypeId, linkTypeId, owner } = fixture
      const { state, activeDiagram, diagramRenderer } = editor
      if (action === 'create') {
        const base = { modelId, ownerId: owner.id, _isNew: true }
        const names = Array.from({ length: size }, (_, i) => ['Alpha', 'Beta'][i] ?? `Service ${i}`)
        state.nodes = [
          ...state.nodes,
          ...names.map(name => ({
            ...base,
            id: `temp-${name.replace(' ', '-')}`,
            name,
            nodeTypeId,
            parsedAttrs: {
              treeOrder: 0,
              notationComponents: {},
              componentProperties: {},
              typeProperties: {},
            },
          })),
        ]
        state.links = [
          ...state.links,
          {
            ...base,
            id: 'temp-link',
            sourceId: 'temp-Alpha',
            targetId: 'temp-Beta',
            linkTypeId,
            parsedAttrs: { notationRelations: {}, relationProperties: {}, typeProperties: {} },
          },
        ]
      }
      if (action === 'move') state.nodes.find(n => n.id === 'temp-Alpha')!.name = 'Moved'
      if (action === 'save' && !(await editor.saveChanges())) throw new Error('Batch save failed')
      if (action === 'private') {
        state.nodes = [
          ...state.nodes,
          {
            id: 'temp-private',
            name: 'Private tree',
            nodeTypeId,
            modelId,
            ownerId: owner.id,
            _isNew: true,
            parsedAttrs: {
              treeOrder: 0,
              notationComponents: {},
              componentProperties: {},
              typeProperties: {},
            },
          },
        ]
        state.diagrams = [
          ...state.diagrams,
          { ...activeDiagram, id: 'temp-private-diagram', name: 'Private diagram', _isNew: true },
        ]
        const attrs = JSON.parse(
          JSON.stringify(activeDiagram.parsedAttrs)
        ) as EditorDiagram['parsedAttrs']
        attrs.instances.nodes[0]!.x = 900
        editor.setDiagramAttrs(attrs)
      }
      if (action === 'clear') {
        const before = activeDiagram.parsedAttrs
        const history = el.__vueParentComponent.setupState!.historyPersist
        const apply = (attrs: EditorDiagram['parsedAttrs']) =>
          history.runWithoutCanvasPersist(() => editor.setDiagramAttrs(attrs))
        editor.executeDiagramHistoryCommand({
          execute: () => apply({ ...before, instances: { nodes: [], edges: [] } }),
          undo: () => apply(before),
        })
      }
      if (action === 'undo') editor.diagramCanvasRef.undo()
      if (action === 'create' || action === 'move') {
        const nodes = [
          { id: 'a', modelNodeId: 'temp-Alpha', x: action === 'create' ? 30 : 110, y: 20 },
          { id: 'b', modelNodeId: 'temp-Beta', x: 420, y: 20 },
        ]
        const edges = [
          { id: 'ab', sourceInstanceId: 'a', targetInstanceId: 'b', modelLinkId: 'temp-link' },
        ]
        for (let i = 2; i < size; i++)
          nodes.push({
            id: `extra-${i}`,
            modelNodeId: `temp-Service-${i}`,
            x: 200 * (i % 50),
            y: 100 * Math.floor(i / 50) + 160,
          })
        editor.setDiagramAttrs({ ...activeDiagram.parsedAttrs, instances: { nodes, edges } })
      }
      const a = diagramRenderer.getNode('instance-a')
      return {
        alpha: a?.label?.text,
        beta: diagramRenderer.getNode('instance-b')?.label?.text,
        x: a?.x,
        edge: !!diagramRenderer.getEdge('edge-ab'),
        dirty: editor.hasUnsavedChanges,
        readOnly: editor.isDiagramReadOnly,
        last:
          size > 2 ? diagramRenderer.getNode(`instance-extra-${size - 1}`)?.label?.text : undefined,
        persisted: activeDiagram.parsedAttrs.instances.nodes.length,
      }
    },
    { action, fixture, size }
  )
}

test.describe('Diagram edit lock / spectator', () => {
  test.describe.configure({ mode: 'default' })

  for (const permission of ['EDIT', 'VIEW'] as const)
    test(`${permission} renders an unsaved scene even when joining late`, async ({ browser }) => {
      test.setTimeout(120000)

      const seedContext = await browser.newContext({ storageState: { cookies: [], origins: [] } })
      try {
        await ensureUser(seedContext.request, {
          email: OWNER_EMAIL,
          password: OWNER_PASSWORD,
          firstName: 'E2E',
          lastName: 'LockOwner',
        })
        await ensureUser(seedContext.request, {
          email: COLLAB_EMAIL,
          password: COLLAB_PASSWORD,
          firstName: 'E2E',
          lastName: 'Collab',
        })
      } finally {
        await seedContext.close()
      }

      const ownerContext = await browser.newContext({ storageState: { cookies: [], origins: [] } })
      const collabContext = await browser.newContext({ storageState: { cookies: [], origins: [] } })
      const ownerPage = await ownerContext.newPage()
      const collabPage = await collabContext.newPage()
      for (const page of [ownerPage, collabPage])
        page.on('pageerror', err => console.error(err.message))
      let fixture: DiagramLockFixture | null = null

      try {
        await loginViaUi(ownerPage, OWNER_EMAIL, OWNER_PASSWORD)
        await loginViaUi(collabPage, COLLAB_EMAIL, COLLAB_PASSWORD)

        const owner = await currentUser(ownerPage)
        const collab = await currentUser(collabPage)
        expect(collab.id).not.toBe(owner.id)

        fixture = await createSharedDiagramFixture(ownerPage, owner, collab.id, permission)

        // Keep background timers active while the other context is in focus.
        await holdDiagramLockAcrossBlur(ownerPage)

        await openModelEditor(ownerPage, fixture.modelId)
        await openDiagramByName(ownerPage, fixture.diagramName)
        await expectOwnLockPip(ownerPage, fixture.diagramName)

        const live = `**/diagram-locks/${fixture.diagramId}/live`
        const size = permission === 'VIEW' ? Number(process.env.E2E_LIVE_SIZE ?? 2) : 2
        const bytes: number[] = []
        ownerPage.on('request', r => {
          if (r.method() !== 'POST' || !r.url().endsWith('/live')) return
          bytes.push(r.postDataBuffer()?.length ?? 0)
          expect(r.postData()).not.toContain('Private')
        })
        await expect
          .poll(() => canvas(ownerPage, 'inspect', fixture!))
          .toMatchObject({ readOnly: false })
        const posted = ownerPage.waitForResponse(
          r => {
            if (!r.url().endsWith('/live') || r.request().method() !== 'POST' || !r.ok())
              return false
            const frame = r.request().postDataJSON()
            return (
              frame.chunkIndex + 1 === frame.chunkCount &&
              (size > 2 || r.request().postData()?.includes('Alpha') === true)
            )
          },
          { timeout: 12000 }
        )
        await canvas(ownerPage, 'create', fixture, size)
        await posted
        console.log(`${permission} initial live bytes without viewers: ${bytes.join('+')}`)
        await ownerPage.route(live, r => r.abort())

        await openModelEditor(collabPage, fixture.modelId)
        await openDiagramByName(collabPage, fixture.diagramName)

        await expectForeignLockPip(collabPage, fixture.diagramName)
        const scene = () =>
          expect.poll(() => canvas(collabPage, 'inspect', fixture!, size), {
            timeout: 10000,
            intervals: [30, 60, 100],
          })
        await scene().toMatchObject({
          alpha: 'Alpha',
          beta: 'Beta',
          edge: true,
          dirty: false,
          readOnly: true,
          persisted: 0,
        })
        if (size > 2) await scene().toMatchObject({ last: `Service ${size - 1}` })
        await expect(collabPage.locator('.model-header__sync')).toContainText(/Lock-?Owner/i)
        await ownerPage.unroute(live)
        if (permission === 'EDIT') {
          const tab = await ownerContext.newPage()
          await openModelEditor(tab, fixture.modelId)
          await tab
            .getByRole('button', { name: /Decide later|Решить позже/ })
            .click({ timeout: 6000 })
          await openDiagramByName(tab, fixture.diagramName)
          await expect
            .poll(() => canvas(tab, 'inspect', fixture!))
            .toMatchObject({ readOnly: true, alpha: 'Alpha', edge: true })
          await tab.close()
          const dialog = ownerPage.waitForEvent('dialog', { timeout: 5000 })
          const reload = ownerPage.reload({ timeout: 5000 }).catch(() => null)
          const warning = await dialog
          expect(warning.type()).toBe('beforeunload')
          await warning.dismiss()
          await reload
          await expectOwnLockPip(ownerPage, fixture.diagramName)
        }
        const start = Date.now()
        await canvas(ownerPage, 'move', fixture, size)
        await scene().toMatchObject({ alpha: 'Moved', x: 110, edge: true })
        console.log(`${permission} live update ${Date.now() - start}ms, ${bytes.at(-1)} bytes`)
        if (permission === 'VIEW') {
          await collabContext.setOffline(true)
          await expect
            .poll(() => canvas(collabPage, 'inspect', fixture!))
            .toMatchObject({ alpha: 'Moved', edge: true })
        }
        await canvas(ownerPage, 'clear', fixture)
        if (permission === 'VIEW') {
          await expect
            .poll(() => canvas(ownerPage, 'inspect', fixture!))
            .toMatchObject({ edge: false })
          await collabContext.setOffline(false)
        }
        await scene().toMatchObject({ edge: false, dirty: false })
        await canvas(ownerPage, 'undo', fixture)
        await scene().toMatchObject({ alpha: 'Moved', beta: 'Beta', edge: true })
        const path = `/models/${fixture.modelId}/my-draft`
        await expect
          .poll(async () => (await apiJson(ownerPage.request, 'GET', path)).data, {
            timeout: 11000,
          })
          .toMatchObject({ status: 'active', changes: { 'node:temp-Alpha': { name: 'Moved' } } })
        console.log(
          `Personal draft ${Buffer.byteLength((await apiJson(ownerPage.request, 'GET', path)).raw)} bytes`
        )
        const personal = await apiJson(collabPage.request, 'GET', path)
        if (permission === 'VIEW') expect(personal.status).toBe(403)
        else expect(personal.data).toMatchObject({ changes: {}, status: 'empty' })
        if (permission === 'EDIT') {
          await canvas(ownerPage, 'save', fixture)
          await scene().toMatchObject({ alpha: 'Moved', beta: 'Beta', edge: true })
          await expect
            .poll(async () => (await apiJson(ownerPage.request, 'GET', path)).data)
            .toMatchObject({ changes: {} })
          await canvas(ownerPage, 'private', fixture)
          await scene().toMatchObject({ x: 900 })
          await expect
            .poll(async () => (await apiJson(ownerPage.request, 'GET', path)).data, {
              timeout: 9000,
            })
            .toMatchObject({
              changes: {
                'node:temp-private': { name: 'Private tree' },
                'diagram:temp-private-diagram': { name: 'Private diagram' },
              },
            })
        }
        // keepalive may finish after the old document and its network listeners have gone.
        // Verify release by the other browser taking over / losing the overlay.
        ownerPage.once('dialog', dialog => dialog.accept())
        await ownerPage.goto('/models')
        await expect
          .poll(() => canvas(collabPage, 'inspect', fixture!), { timeout: 21000 })
          .toMatchObject({
            edge: permission === 'EDIT',
            dirty: false,
            persisted: permission === 'EDIT' ? 2 : 0,
            readOnly: permission === 'VIEW',
          })
        if (permission === 'EDIT') {
          await canvas(collabPage, 'clear', fixture)
          await canvas(collabPage, 'save', fixture)
        }
        await collabPage.goto('/models')
        const device = await browser.newContext({ storageState: { cookies: [], origins: [] } })
        try {
          const fresh = await device.newPage()
          await loginViaUi(fresh, OWNER_EMAIL, OWNER_PASSWORD)
          await openModelEditor(fresh, fixture.modelId)
          const changes = fresh.locator('.draft-restore__item')
          if (permission === 'VIEW') {
            await expect(changes).toHaveCount(size + 2)
            await changes
              .filter({ hasText: fixture.diagramName })
              .locator('button.btn--primary')
              .click()
            await expect(changes).toHaveCount(0)
            await openDiagramByName(fresh, fixture.diagramName)
            await expect
              .poll(() => canvas(fresh, 'inspect', fixture!))
              .toMatchObject({ alpha: 'Moved', beta: 'Beta', edge: true, dirty: true })
            fresh.once('dialog', dialog => dialog.accept())
            await fresh.goto('/models')
          } else {
            await expect(changes).toHaveCount(3)
            await expect(
              changes.filter({ hasText: fixture.diagramName }).locator('strong')
            ).toContainText(/Versions differ|Версии различаются/)
            await changes.filter({ hasText: 'Private tree' }).locator('button.btn--primary').click()
            await expect(changes).toHaveCount(2)
            await changes
              .filter({ hasText: fixture.diagramName })
              .locator('button.btn--secondary')
              .click()
            await expect(changes).toHaveCount(1)
            await expect(changes).toContainText('Private diagram')
          }
        } finally {
          await device.close()
        }
      } finally {
        if (fixture) {
          await cleanupDiagramLockFixture(ownerPage, fixture)
        }
        await collabContext.close()
        await ownerContext.close()
      }
    })
})
