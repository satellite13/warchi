import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import ModelDraftRestoreModal from './ModelDraftRestoreModal.vue'
import type { ModelDraftChange } from '../utils/modelDraftChanges'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'models.draftSummary') return `${params?.name}|${params?.time}`
      return key
    },
    locale: { value: 'ru' },
  }),
}))

vi.mock('@/utils/formatDate', () => ({
  formatDate: () => '25 нояб. 2026, 17:00',
}))

const modalStub = {
  props: ['title'],
  template: '<section><h1>{{ title }}</h1><slot /><slot name="footer" /></section>',
}

const diagram: ModelDraftChange = {
  kind: 'diagram',
  id: 'd-1',
  name: 'Landscape',
  status: 'dirty',
}
const node: ModelDraftChange = {
  kind: 'node',
  id: 'n-1',
  name: 'Billing',
  status: 'new',
}

function mountModal(changes: ModelDraftChange[]) {
  return mount(ModelDraftRestoreModal, {
    props: {
      modelName: 'Architecture',
      savedAt: 1_763_000_000_000,
      changes,
    },
    global: {
      stubs: { BaseModal: modalStub },
    },
  })
}

describe('ModelDraftRestoreModal', () => {
  it('names the model, the change time, and each object', () => {
    const wrapper = mountModal([diagram, node])

    expect(wrapper.get('h1').text()).toBe('models.draftTitleMany')
    expect(wrapper.text()).toContain('Architecture|25 нояб. 2026, 17:00')
    expect(wrapper.text()).toContain('Landscape')
    expect(wrapper.text()).toContain('Billing')
    expect(wrapper.text()).toContain('models.draftKindDiagram')
    expect(wrapper.text()).toContain('models.draftStatusNew')
  })

  it('uses the singular title for one object', () => {
    const wrapper = mountModal([diagram])
    expect(wrapper.get('h1').text()).toBe('models.draftTitle')
  })

  it('emits restore or server only for the clicked object', async () => {
    const wrapper = mountModal([diagram, node])
    const rows = wrapper.findAll('.draft-restore__item')

    await rows[1]!.findAll('button')[0]!.trigger('click')
    await rows[0]!.findAll('button')[1]!.trigger('click')

    expect(wrapper.emitted('discard')).toEqual([[node]])
    expect(wrapper.emitted('restore')).toEqual([[diagram]])
  })

  it('closes without choosing when the user decides later', async () => {
    const wrapper = mountModal([diagram])
    const later = wrapper
      .findAll('button')
      .find(button => button.text() === 'models.draftDecideLater')
    await later!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
