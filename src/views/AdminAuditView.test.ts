import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockApiGet = vi.fn()

vi.mock('@/composables/useApi', () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
}))

const messages: Record<string, string> = {
  'admin.audit.title': 'Аудит действий',
  'admin.audit.subtitle': 'Журнал изменений',
  'admin.audit.entityLabel': 'Сущность',
  'admin.audit.operation': 'Операция',
  'admin.audit.user': 'Пользователь',
  'admin.audit.userPlaceholder': 'email или LDAP-логин, можно частично',
  'admin.audit.rowId': 'ID строки',
  'admin.audit.periodFrom': 'С',
  'admin.audit.periodTo': 'По',
  'admin.audit.apply': 'Найти',
  'admin.audit.reset': 'Сбросить',
  'admin.audit.time': 'Время',
  'admin.audit.details': 'Детали',
  'admin.audit.oldValues': 'Было',
  'admin.audit.newValues': 'Стало',
  'admin.audit.empty': 'Нет записей',
  'admin.audit.loading': 'Загрузка...',
  'admin.audit.pageOf': 'Стр. {page} из {pages}',
  'admin.audit.entity.diagrams': 'Диаграммы',
  'admin.audit.entity.models': 'Модели',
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

import AdminAuditView from './AdminAuditView.vue'

const auditRow = {
  id: 'a-1',
  tableName: 'diagrams',
  operation: 'UPDATE',
  rowId: '486a7c15-dcd0-4d9f-9ce2-84e6f0297a05',
  oldValues: '{"deleted":false}',
  newValues: '{"deleted":true}',
  changedById: 'u-1',
  changedByEmail: 'grunya404@gmail.com',
  changedAt: '2026-12-01T14:41:41.128Z',
}

function mountView() {
  mockApiGet.mockResolvedValue({
    success: true,
    data: { items: [auditRow], total: 1, page: 0, size: 25 },
  })
  return mount(AdminAuditView)
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('AdminAuditView', () => {
  it('loads entries and renders user, entity and operation', async () => {
    const wrapper = await mountView()
    await flushPromises()

    expect(wrapper.text()).toContain('grunya404@gmail.com')
    expect(wrapper.text()).toContain('Диаграммы')
    expect(wrapper.text()).toContain('UPDATE')
    wrapper.unmount()
  })

  it('passes filters into the audit-log query', async () => {
    const wrapper = await mountView()
    await flushPromises()

    const selects = wrapper.findAll('select')
    await selects[0]!.setValue('diagrams')
    await selects[1]!.setValue('UPDATE')
    const inputs = wrapper.findAll('input')
    expect(inputs[0]!.attributes('placeholder')).toContain('LDAP')
    await inputs[0]!.setValue('admin@lmru.tech')

    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    const url = mockApiGet.mock.calls.at(-1)![0] as string
    expect(url).toContain('tableName=diagrams')
    expect(url).toContain('operation=UPDATE')
    expect(url).toContain('changedByEmail=admin%40lmru.tech')
    expect(url).toContain('sort=changedAt%2Cdesc')
    wrapper.unmount()
  })

  it('toggles the details panel with pretty values', async () => {
    const wrapper = await mountView()
    await flushPromises()

    expect(wrapper.text()).not.toContain('"deleted"')
    const detailsButton = wrapper.findAll('button').find(b => b.text().includes('Детали'))
    await detailsButton!.trigger('click')

    expect(wrapper.text()).toContain('"deleted": false')
    expect(wrapper.text()).toContain('"deleted": true')
    wrapper.unmount()
  })
})
