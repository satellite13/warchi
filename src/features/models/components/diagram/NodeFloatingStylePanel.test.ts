import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import NodeFloatingStylePanel from './NodeFloatingStylePanel.vue'
import type { DiagramStyle } from '@/domain/attrs/notationAttrs'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('@/components/ui/UiIcon.vue', () => ({
  default: { template: '<i class="ui-icon" />', props: ['name'] },
}))

const baseAnchor = { x: 200, y: 120 }
const containerSize = { width: 1000, height: 700 }

function mountPanel(
  overrides: Partial<InstanceType<typeof NodeFloatingStylePanel>['$props']> = {}
) {
  return mount(NodeFloatingStylePanel, {
    props: {
      targetKind: 'node' as const,
      anchor: baseAnchor,
      anchorBottomY: 180,
      containerSize,
      currentStyle: undefined,
      displayName: 'Service A',
      modelEntityId: 'node-1',
      isNote: false,
      componentOptions: [],
      componentId: null,
      canRestoreStyle: false,
      ...overrides,
    },
  })
}

describe('NodeFloatingStylePanel', () => {
  it('renders a one-row toolbar with the name, swatches and action buttons', () => {
    const wrapper = mountPanel({ currentStyle: { nodeShape: 'diamond', fillColor: '#123456' } })
    expect(wrapper.find('.floating-style-panel').classes()).toContain('floating-style-panel')
    expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe('Service A')
    expect(wrapper.find('.fsp-shape__trigger').exists()).toBe(true)
    expect(wrapper.findAll('.fsp-drag circle')).toHaveLength(6)
    // Swatches: fill, stroke, label color.
    expect(wrapper.findAll('input[type="color"]')).toHaveLength(3)
    // Action buttons live in the same row: expand + close (restore hidden).
    expect(wrapper.find('button[title="nodeStyle.expandStylePanel"]').exists()).toBe(true)
    expect(wrapper.find('button[title="common.close"]').exists()).toBe(true)
    expect(wrapper.find('button[title="nodeStyle.restoreFromNotation"]').exists()).toBe(false)
  })

  it('keeps composite figures editable without the shape switcher', () => {
    const wrapper = mountPanel({
      isComposite: true,
      currentStyle: { nodeShape: 'composite', fillColor: '#abcdef' },
    })
    expect(wrapper.find('.floating-style-panel').exists()).toBe(true)
    expect(wrapper.find('.fsp-shape__trigger').exists()).toBe(false)
    expect(wrapper.findAll('input[type="color"]')).toHaveLength(3)
    expect(wrapper.find('button[title="nodeStyle.expandStylePanel"]').exists()).toBe(true)
  })

  it('emits merged fill/stroke changes from the color swatches', async () => {
    const currentStyle: DiagramStyle = { nodeShape: 'rectangle', labelColor: '#111111' }
    const wrapper = mountPanel({ currentStyle })
    // Swatch order in the row: fill, stroke, label text color.
    const fill = wrapper.findAll('input[type="color"]')[0]!
    ;(fill.element as HTMLInputElement).value = '#00ff00'
    await fill.trigger('change')
    expect(wrapper.emitted('style-change')![0]![0]).toEqual({
      nodeShape: 'rectangle',
      labelColor: '#111111',
      fillColor: '#00ff00',
      fillOpacity: 1,
    })
    // The canvas recomputes the effective style after each change — simulate it.
    await wrapper.setProps({
      currentStyle: { ...currentStyle, fillColor: '#00ff00', fillOpacity: 1 },
    })
    const stroke = wrapper.findAll('input[type="color"]')[1]!
    ;(stroke.element as HTMLInputElement).value = '#0000ff'
    await stroke.trigger('change')
    expect(wrapper.emitted('style-change')![1]![0]).toEqual({
      nodeShape: 'rectangle',
      labelColor: '#111111',
      fillColor: '#00ff00',
      fillOpacity: 1,
      strokeColor: '#0000ff',
      strokeOpacity: 1,
    })
  })

  it('emits label rename on text change, toggles label visibility and blocks rename for notes', async () => {
    const wrapper = mountPanel({ displayName: 'Old name' })
    const input = wrapper.find('input[type="text"]')
    ;(input.element as HTMLInputElement).value = 'New name'
    await input.trigger('change')
    expect(wrapper.emitted('label-change')).toEqual([['node-1', 'New name']])

    await wrapper.find('button[title="nodeStyle.showLabel"]').trigger('click')
    expect(wrapper.emitted('style-change')!.at(-1)![0]).toMatchObject({ showLabel: false })

    const noteWrapper = mountPanel({ displayName: 'Note text', isNote: true })
    const noteInput = noteWrapper.find('input[type="text"]')
    expect((noteInput.element as HTMLInputElement).disabled).toBe(true)
  })

  it('picks a drawn shape and a drawn stroke from the node toolbar', async () => {
    const wrapper = mountPanel({ currentStyle: { nodeShape: 'rectangle' } })
    await wrapper.find('.fsp-shape__trigger').trigger('click')
    const items = wrapper.findAll('.fsp-shape__item')
    expect(items).toHaveLength(3)
    await items[2]!.trigger('click')
    expect(wrapper.emitted('style-change')![0]![0]).toMatchObject({ nodeShape: 'diamond' })

    await wrapper.findAll('.fsp-segmented__btn')[1]!.trigger('click')
    expect(wrapper.emitted('style-change')!.at(-1)![0]).toMatchObject({ lineDash: [8, 4] })
  })

  it('emits bind-component when another component is selected', async () => {
    const wrapper = mountPanel({
      componentOptions: [
        { id: 'c1', name: 'C1' },
        { id: 'c2', name: 'C2' },
      ],
      componentId: 'c1',
    })
    // The component select is the first control in the row.
    const componentSelect = wrapper.find('select')
    ;(componentSelect.element as HTMLSelectElement).value = 'c2'
    await componentSelect.trigger('change')
    expect(wrapper.emitted('bind-component')).toEqual([['c2']])
  })

  it('shows the restore button only when an override exists', async () => {
    const plain = mountPanel({ canRestoreStyle: false })
    expect(plain.find('button[title="nodeStyle.restoreFromNotation"]').exists()).toBe(false)

    const overridden = mountPanel({ canRestoreStyle: true })
    await overridden.find('button[title="nodeStyle.restoreFromNotation"]').trigger('click')
    expect(overridden.emitted('restore-style')).toHaveLength(1)
  })

  it('closes on Escape and via the close button', async () => {
    const wrapper = mountPanel()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.find('button[title="common.close"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(2)
    await wrapper.find('button[title="nodeStyle.expandStylePanel"]').trigger('click')
    expect(wrapper.emitted('expand')).toHaveLength(1)
  })

  it('anchors above the node and clamps to the container', async () => {
    const wrapper = mountPanel({ anchor: { x: 20, y: 300 } })
    await wrapper.vm.$nextTick()
    const style = wrapper.find('.floating-style-panel').attributes('style')
    expect(style).toContain('translate(-50%, -100%)')
  })

  it('renders edge controls for lines: type, dash, color, width, markers', () => {
    const wrapper = mountPanel({
      targetKind: 'edge',
      currentStyle: { edgeType: 'polyline', strokeColor: '#123456', strokeWidth: 3 },
    })
    // No node-only controls in the edge row.
    expect(wrapper.find('input[type="text"]').exists()).toBe(false)
    expect(wrapper.findAll('input[type="color"]').length).toBe(2)
    // Three selects: line type, start marker, end marker.
    const selects = wrapper.findAll('select')
    expect(selects).toHaveLength(3)
    const typeOptions = selects[0]!.findAll('option').map(o => o.element.value)
    expect(typeOptions).toEqual(['straight', 'polyline', 'editable-polyline', 'bezier'])
    expect((selects[0]!.element as HTMLSelectElement).value).toBe('polyline')
    const markerOptions = selects[1]!.findAll('option').map(o => o.element.value)
    expect(markerOptions).toContain('none')
    expect(markerOptions).toContain('arrow')
    expect(markerOptions).toContain('stealth')
    // Dash segmented control with two buttons.
    expect(wrapper.findAll('.fsp-segmented__btn')).toHaveLength(2)
  })

  it('emits only the edge type the user picked', async () => {
    const wrapper = mountPanel({
      targetKind: 'edge',
      currentStyle: { strokeColor: '#123456', strokeWidth: 3 },
    })
    const select = wrapper.find('select')
    expect((select.element as HTMLSelectElement).value).toBe('')
    ;(select.element as HTMLSelectElement).value = 'straight'
    await select.trigger('change')
    expect(wrapper.emitted('style-change')![0]![0]).toEqual({
      edgeType: 'straight',
    })
  })

  it('emits dash toggles, width and markers without ghost-writing unset defaults', async () => {
    const wrapper = mountPanel({
      targetKind: 'edge',
      // Relation-bound style: no marker/width keys — the toolbar must not invent them.
      currentStyle: { edgeType: 'bezier', strokeColor: '#123456' },
    })
    // Color change only touches color. Opacity is included only when already set.
    const color = wrapper.find('input[type="color"]')
    ;(color.element as HTMLInputElement).value = '#abcdef'
    await color.trigger('change')
    expect(wrapper.emitted('style-change')![0]![0]).toEqual({
      strokeColor: '#abcdef',
    })

    // Dash on → lineDash array; dash off → explicit undefined (drops the key).
    await wrapper.findAll('.fsp-segmented__btn')[1]!.trigger('click')
    expect(wrapper.emitted('style-change')![1]![0]).toMatchObject({ lineDash: [8, 4] })
    await wrapper.setProps({
      currentStyle: { edgeType: 'bezier', strokeColor: '#123456', lineDash: [8, 4] },
    })
    await wrapper.findAll('.fsp-segmented__btn')[0]!.trigger('click')
    expect(wrapper.emitted('style-change')![2]![0]).toMatchObject({ lineDash: [] })

    // Stroke width via the number input.
    const width = wrapper.find('input[type="number"]')
    ;(width.element as HTMLInputElement).value = '5'
    await width.trigger('change')
    expect(wrapper.emitted('style-change')![3]![0]).toMatchObject({ strokeWidth: 5 })

    // Endpoint markers via the two marker selects.
    const markerSelects = wrapper.findAll('select').slice(1)
    ;(markerSelects[0]!.element as HTMLSelectElement).value = 'diamond'
    await markerSelects[0]!.trigger('change')
    expect(wrapper.emitted('style-change')![4]![0]).toMatchObject({ startMarkerType: 'diamond' })
    ;(markerSelects[1]!.element as HTMLSelectElement).value = 'stealth'
    await markerSelects[1]!.trigger('change')
    expect(wrapper.emitted('style-change')![5]![0]).toMatchObject({ endMarkerType: 'stealth' })
  })

  it('does not pin unset type or markers when width changes', async () => {
    const wrapper = mountPanel({
      targetKind: 'edge',
      currentStyle: { strokeColor: '#123456' },
    })
    const selects = wrapper.findAll('select')
    expect((selects[0]!.element as HTMLSelectElement).value).toBe('')
    expect((selects[1]!.element as HTMLSelectElement).value).toBe('')
    expect((selects[2]!.element as HTMLSelectElement).value).toBe('')
    const width = wrapper.find('input[type="number"]')
    ;(width.element as HTMLInputElement).value = '5'
    await width.trigger('change')
    expect(wrapper.emitted('style-change')![0]![0]).toEqual({ strokeWidth: 5 })
  })
})
