import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockElementWidth } from '@/test/mockElementWidth'
import IconToolbar from './IconToolbar.vue'

describe('IconToolbar dropdown caret', () => {
  const mountToolbar = () =>
    mount(IconToolbar, {
      props: {
        buttons: [
          { icon: 'pan_tool', event: 'pan', title: 'Pan' },
          {
            icon: 'more_vert',
            event: 'menu-view',
            title: 'View',
            dropdown: [{ icon: 'fit_screen', label: 'Fit', event: 'fit' }],
          },
          {
            icon: 'ios_share',
            event: 'menu-export',
            title: 'Export',
            dropdown: [{ icon: 'image', label: 'PNG', event: 'png' }],
          },
        ],
      },
      global: {
        stubs: {
          // Стаб с data-icon, чтобы проверять иконки кнопок и кареток.
          UiIcon: { template: '<i :data-icon="name" />', props: ['name'] },
        },
      },
    })

  it('renders no caret triangle on dropdown buttons', () => {
    const wrapper = mountToolbar()
    expect(wrapper.find('.icon-toolbar__caret').exists()).toBe(false)
    expect(wrapper.html()).not.toContain('data-icon="arrow_drop_down"')
  })

  it('keeps dropdown buttons functional: click opens menu, item click emits action', async () => {
    const wrapper = mountToolbar()
    const viewBtn = wrapper
      .findAll('button.icon-toolbar__btn--dd')
      .find(b => b.attributes('title') === 'View')
    expect(viewBtn).toBeTruthy()
    await viewBtn!.trigger('click')
    const item = wrapper.findAll('.icon-toolbar__menu-item').find(w => w.text().includes('Fit'))
    expect(item).toBeTruthy()
    await item!.trigger('click')
    expect(wrapper.emitted('action')).toEqual([['fit']])
  })
})

describe('IconToolbar overflow menu', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function mountCompact() {
    const resize = mockElementWidth()
    const wrapper = mount(IconToolbar, {
      props: {
        overflowEnabled: true,
        moreLabel: 'More',
        buttons: [
          { icon: 'undo', event: 'undo', title: 'Undo', overflowPriority: 90 },
          { icon: 'save', event: 'save', title: 'Save', overflowPriority: 100 },
          { icon: 'ios_share', event: 'export', title: 'Export', overflowPriority: 10 },
        ],
      },
      global: {
        stubs: { UiIcon: { template: '<i :data-icon="name" />', props: ['name'] } },
      },
    })
    resize(wrapper.element, 80)
    await wrapper.vm.$nextTick()
    return { wrapper, resize }
  }

  it('keeps save visible and returns hidden actions when the container grows', async () => {
    const { wrapper, resize } = await mountCompact()
    const titles = wrapper
      .findAll('button.icon-toolbar__btn:not([aria-label="More"])')
      .map(b => b.attributes('title'))
      .filter(Boolean)
    expect(titles).toContain('Save')
    expect(titles).not.toContain('Export')
    const more = wrapper.find('button[aria-label="More"]')
    expect(more.exists()).toBe(true)
    expect(more.attributes('aria-haspopup')).toBe('true')
    await more.trigger('click')
    resize(wrapper.element, 180)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('button[title="Export"]').exists()).toBe(true)
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    resize(wrapper.element, 80)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button[aria-label="More"]').attributes('aria-expanded')).toBe('false')
  })

  it('emits the original action when a hidden button is chosen from ⋯', async () => {
    const { wrapper } = await mountCompact()
    const more = wrapper.find('button[aria-label="More"]')
    expect(more.exists()).toBe(true)
    await more.trigger('click')
    const exportItem = wrapper
      .findAll('.icon-toolbar__menu-item')
      .find(w => w.text().includes('Export'))
    expect(exportItem).toBeTruthy()
    await exportItem!.trigger('click')
    expect(wrapper.emitted('action')).toEqual([['export']])
  })

  it('keeps More expanded inside a nested dropdown until an item is selected', async () => {
    const { wrapper } = await mountCompact()
    await wrapper.setProps({
      buttons: [
        { icon: 'save', event: 'save', overflowPriority: 100 },
        { icon: 'undo', event: 'undo' },
        {
          icon: 'image',
          event: 'export',
          title: 'Export',
          dropdown: [{ label: 'PNG', event: 'png' }],
        },
      ],
    })
    const more = wrapper.get('button[aria-label="More"]')
    await more.trigger('click')
    await wrapper
      .findAll('[role="menuitem"]')
      .find(b => b.text().includes('Export'))!
      .trigger('click')
    expect(more.attributes('aria-expanded')).toBe('true')
    await wrapper.get('.icon-toolbar__menu-sub [role="menuitem"]').trigger('click')
    expect(wrapper.emitted('action')).toEqual([['png']])
    expect(more.attributes('aria-expanded')).toBe('false')
  })
})
