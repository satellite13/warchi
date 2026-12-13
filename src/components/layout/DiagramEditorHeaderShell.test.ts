import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockElementWidth } from '@/test/mockElementWidth'
import DiagramEditorHeaderShell from './DiagramEditorHeaderShell.vue'

function mountShell(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  return mount(DiagramEditorHeaderShell, {
    props: {
      backTitle: 'Back',
      ...props,
    },
    slots: {
      title: '<span class="title-slot">Title</span>',
      toolbar: '<div class="toolbar-slot">tb</div>',
      ...slots,
    },
    global: {
      stubs: {
        UiIcon: { template: '<i class="ui-icon" :data-name="name" />', props: ['name'] },
        AppLogo: {
          name: 'AppLogo',
          props: ['size', 'showTitle'],
          template: '<div class="app-logo" />',
        },
        AppTooltip: { template: '<span class="app-tooltip-stub"><slot /></span>' },
      },
    },
  })
}

describe('DiagramEditorHeaderShell', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('renders back, logo, title, version and toolbar', async () => {
    const wrapper = mountShell({ version: '1.2.0' })
    expect(wrapper.find('.deh__version').text()).toBe('1.2.0')
    expect(wrapper.find('.title-slot').text()).toBe('Title')
    expect(wrapper.find('.toolbar-slot').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'AppLogo' }).props('showTitle')).toBe(false)
    await wrapper.find('.deh__back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })

  it('uses canvas chrome when canvasMode is on', () => {
    const wrapper = mountShell({ canvasMode: true })
    expect(wrapper.find('.deh-canvas').exists()).toBe(true)
    expect(wrapper.find('.deh').exists()).toBe(false)
    expect(wrapper.find('.toolbar-slot').exists()).toBe(true)
  })

  it('keeps the center and info columns when the main toolbar is hidden', () => {
    const wrapper = mountShell(
      { hideToolbar: true },
      { info: '<span class="info-slot">info</span>' }
    )
    expect(wrapper.find('.toolbar-slot').exists()).toBe(false)
    expect(wrapper.find('.info-slot').text()).toBe('info')
    expect(wrapper.find('.deh__center').exists()).toBe(true)
  })

  it('switches to compact density below the width threshold', async () => {
    const resize = mockElementWidth()
    const wrapper = mountShell()
    resize(wrapper.element, 900)
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-density')).toBe('compact')
    resize(wrapper.element, 1400)
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-density')).toBe('comfortable')
  })

  it('observes the new root after switching to canvas and back', async () => {
    const resize = mockElementWidth()
    const wrapper = mountShell()
    await wrapper.setProps({ canvasMode: true })
    resize(wrapper.element, 480)
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-density')).toBe('compact')
    await wrapper.setProps({ canvasMode: false })
    resize(wrapper.element, 1600)
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-density')).toBe('comfortable')
  })
})
