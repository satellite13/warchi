import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockApiGet = vi.fn()
const mockApiPost = vi.fn()

vi.mock('@/composables/useApi', () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
  apiPost: (...args: unknown[]) => mockApiPost(...args),
  apiDelete: vi.fn(),
}))

const messages: Record<string, string> = {
  'adminDeleted.title': 'Удалённые объекты',
  'adminDeleted.subtitle': 'Корзина',
  'adminDeleted.deletedModels': 'Модели',
  'adminDeleted.deletedNotations': 'Нотации',
  'adminDeleted.deletedNodeTypes': 'Типы узлов',
  'adminDeleted.deletedLinkTypes': 'Типы связей',
  'adminDeleted.deletedShapes': 'Формы',
  'adminDeleted.deletedDiagrams': 'Диаграммы',
  'adminDeleted.loading': 'Загрузка...',
  'adminDeleted.emptyModels': 'Нет удалённых моделей',
  'adminDeleted.emptyNotations': 'Нет удалённых нотаций',
  'adminDeleted.emptyNodeTypes': 'Нет удалённых типов узлов',
  'adminDeleted.emptyLinkTypes': 'Нет удалённых типов связей',
  'adminDeleted.emptyShapes': 'Нет удалённых форм',
  'adminDeleted.emptyDiagrams': 'Нет удалённых диаграмм',
  'adminDeleted.name': 'Название',
  'adminDeleted.version': 'Версия',
  'adminDeleted.model': 'Модель',
  'adminDeleted.deleted': 'Удалено',
  'adminDeleted.purgeAt': 'Автоудаление',
  'adminDeleted.deletePermanently': 'Удалить навсегда',
  'adminDeleted.deletedSuccess': 'Объект удалён навсегда',
  'adminDeleted.restore': 'Восстановить',
  'adminDeleted.restoreSuccess': 'Диаграмма восстановлена',
  'adminDeleted.purgeInDaysHours': 'через {d} д {h} ч',
  'adminDeleted.purgeInHoursMinutes': 'через {h} ч {m} мин',
  'adminDeleted.purgeInMinutes': 'через {m} мин',
  'adminDeleted.purgeOnNextRun': 'при ближайшей очистке',
  'adminDeleted.purgePostponed': 'Отложено',
  'adminDeleted.depsComments': 'Комментарии: {n}',
  'adminDeleted.depsFavorites': 'В избранном: {n}',
  'adminDeleted.depsShareLinks': 'Публичные ссылки: {n}',
  'adminDeleted.entityNodeType': 'тип узла',
  'adminDeleted.entityLinkType': 'тип связи',
  'adminDeleted.entityShape': 'форму',
  'adminDeleted.entityDiagram': 'диаграмму',
  'models.entityLabelAccusative': 'модель',
  'notations.entityLabelAccusative': 'нотацию',
}

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      const template = messages[key] ?? key
      return template.replace(/\{(\w+)\}/g, (_m, name: string) => String(params?.[name] ?? ''))
    },
    locale: ref('ru'),
  }),
}))

import AdminDeletedView from './AdminDeletedView.vue'

const emptyList = { items: [], total: 0, page: 0, size: 50 }

const diagramTrashItem = {
  id: 'd-1',
  name: '01 - Получение данных о ПВЗ Озон',
  version: '1.0.0',
  modelId: 'm-1',
  modelName: 'Модель ПВЗ',
  ownerId: 'u-1',
  notationId: 'n-1',
  nodeId: null,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-05T07:51:37Z',
  deletedAt: '2026-11-05T07:51:37Z',
  purgeAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
}

function stubApiGet(trashItem: Record<string, unknown> = diagramTrashItem): void {
  mockApiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/diagrams/deleted')) {
      return { success: true, data: { items: [trashItem], total: 1, page: 0, size: 50 } }
    }
    return { success: true, data: emptyList }
  })
}

async function mountView(trashItem?: Record<string, unknown>): Promise<VueWrapper> {
  stubApiGet(trashItem)
  mockApiPost.mockResolvedValue({ success: true, data: {} })
  const wrapper = mount(AdminDeletedView)
  await flushPromises()
  return wrapper
}

function findTab(wrapper: VueWrapper, label: string) {
  return wrapper
    .findAll('button[role="tab"]')
    .find(b => b.text().replace(/\d+$/, '').trim() === label)
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('AdminDeletedView', () => {
  it('shows entity tabs with counts and empty states', async () => {
    const wrapper = await mountView()

    const tabs = wrapper.findAll('button[role="tab"]')
    expect(tabs).toHaveLength(6)
    expect(findTab(wrapper, 'Диаграммы')?.text()).toContain('1')

    expect(wrapper.text()).not.toContain('01 - Получение данных о ПВЗ Озон')
    wrapper.unmount()
  })

  it('lists trash diagrams with model and purge countdown on the diagrams tab', async () => {
    const wrapper = await mountView()

    await findTab(wrapper, 'Диаграммы')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('01 - Получение данных о ПВЗ Озон')
    expect(wrapper.text()).toContain('Модель ПВЗ')
    expect(wrapper.text()).toMatch(/через 1 д/)
    wrapper.unmount()
  })

  it('shows postponed purge with dependencies tooltip for used diagrams', async () => {
    const wrapper = await mountView({
      ...diagramTrashItem,
      dependencies: { comments: 3, favorites: 2, previewLinks: 1 },
    })

    await findTab(wrapper, 'Диаграммы')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Отложено')
    expect(wrapper.text()).not.toMatch(/через 1 д/)

    const badge = wrapper.find('.ad-purge-blocked')
    expect(badge.exists()).toBe(true)
    expect(badge.attributes('aria-label')).toBe(
      'Комментарии: 3 · В избранном: 2 · Публичные ссылки: 1'
    )
    wrapper.unmount()
  })

  it('restores a trash diagram via POST and removes it from the list', async () => {
    const wrapper = await mountView()

    await findTab(wrapper, 'Диаграммы')!.trigger('click')
    await flushPromises()

    const restoreButton = wrapper.findAll('button').find(b => b.text() === 'Восстановить')
    expect(restoreButton).toBeDefined()

    await restoreButton!.trigger('click')
    await flushPromises()

    expect(mockApiPost).toHaveBeenCalledWith('/diagrams/d-1/restore', {})
    expect(wrapper.text()).not.toContain('01 - Получение данных о ПВЗ Озон')
    expect(wrapper.text()).toContain('Диаграмма восстановлена')
    wrapper.unmount()
  })
})
