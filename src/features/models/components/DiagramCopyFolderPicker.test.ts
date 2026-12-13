import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NodeResponse } from '@/types/api'
import type { LazyFolderScopeState } from '../composables/useLazyFolderTree'
import DiagramCopyFolderPicker from './DiagramCopyFolderPicker.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))

const searchState = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ref } = require('vue') as typeof import('vue')
  return {
    query: ref(''),
    hits: ref(
      [] as Array<{
        id: string
        name: string
        parentId?: string | null
        pathNames: string[] | null
        breadcrumb: string | null
      }>
    ),
    loading: ref(false),
    error: ref(null as string | null),
    retry: vi.fn(async () => {}),
  }
})

vi.mock('../composables/useFolderSearch', () => ({
  useFolderSearch: () => ({
    query: searchState.query,
    hits: searchState.hits,
    loading: searchState.loading,
    error: searchState.error,
    retry: searchState.retry,
  }),
  folderSearchBreadcrumb: (pathNames: string[] | null | undefined) => {
    if (!pathNames || pathNames.length <= 1) return null
    return pathNames.slice(0, -1).reverse().join(' / ')
  },
}))

const folder = (id: string, name: string, hasChildren = true): NodeResponse =>
  ({
    id,
    name,
    modelId: 'model-1',
    ownerId: 'owner-1',
    nodeTypeId: 'directory',
    parentNodeId: null,
    hasChildren,
  }) as NodeResponse

const loadedScope = (rows: NodeResponse[] = []): LazyFolderScopeState => ({
  rows,
  nextPage: 1,
  hasMore: false,
  loading: false,
  error: null,
  failedPage: null,
  expanded: true,
})

function mountPicker(options: {
  visibleRows: Array<{ node: NodeResponse; depth: number }>
  scopes: Map<string, LazyFolderScopeState>
  modelValue?: string | null
  syncManaged?: boolean
  viewsFolderId?: string | null
}) {
  const folderTree = {
    scopes: ref(options.scopes),
    visibleRows: computed(() => options.visibleRows),
    setModel: vi.fn(),
    loadRoot: vi.fn(async () => {}),
    toggleFolder: vi.fn(async () => {}),
    loadMore: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
  }

  return mount(DiagramCopyFolderPicker, {
    props: {
      modelValue: options.modelValue ?? null,
      modelId: 'model-1',
      folderTree: folderTree as never,
      syncManaged: options.syncManaged,
      viewsFolderId: options.viewsFolderId,
    },
    global: {
      stubs: {
        UiIcon: true,
        SearchInput: {
          props: ['modelValue', 'placeholder', 'compact'],
          emits: ['update:modelValue'],
          template:
            '<input data-test="folder-search" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
      },
    },
  })
}

describe('DiagramCopyFolderPicker', () => {
  beforeEach(() => {
    searchState.query.value = ''
    searchState.hits.value = []
    searchState.loading.value = false
    searchState.error.value = null
    searchState.retry.mockClear()
  })

  it('does not render an empty status row between an expanded folder and its loaded children', () => {
    const views = folder('views', 'Views')
    const strategy = folder('strategy', 'Strategy')

    const wrapper = mountPicker({
      visibleRows: [
        { node: views, depth: 0 },
        { node: strategy, depth: 1 },
      ],
      scopes: new Map([
        ['root', loadedScope([views])],
        ['node:views', loadedScope([strategy])],
        ['node:strategy', { ...loadedScope(), expanded: false }],
      ]),
    })

    const statusRows = wrapper.findAll('.diagram-copy-folder-picker__status')
    expect(statusRows).toHaveLength(0)

    const names = wrapper.findAll('.diagram-copy-folder-picker__name').map(node => node.text())
    expect(names).toEqual(['Views', 'Strategy'])
  })

  it('keeps the status row while an expanded folder is still loading children', () => {
    const views = folder('views', 'Views')

    const wrapper = mountPicker({
      visibleRows: [{ node: views, depth: 0 }],
      scopes: new Map([
        ['root', loadedScope([views])],
        [
          'node:views',
          {
            rows: [],
            nextPage: 0,
            hasMore: true,
            loading: true,
            error: null,
            failedPage: null,
            expanded: true,
          },
        ],
      ]),
    })

    expect(wrapper.find('.diagram-copy-folder-picker__status').exists()).toBe(true)
    expect(wrapper.text()).toContain('models.diagramCopy.loadingFolders')
  })

  it('replaces the lazy tree with flat folder hits while searching', async () => {
    const views = folder('views', 'Views')
    searchState.query.value = 'strat'
    searchState.hits.value = [
      {
        id: 'strategy',
        name: 'Strategy',
        pathNames: ['Views', 'Strategy'],
        breadcrumb: 'Views',
      },
    ]

    const wrapper = mountPicker({
      visibleRows: [{ node: views, depth: 0 }],
      scopes: new Map([['root', loadedScope([views])]]),
    })

    expect(wrapper.find('[data-test="folder-search"]').exists()).toBe(true)
    expect(wrapper.find('.diagram-copy-folder-picker__toggle').exists()).toBe(false)
    expect(wrapper.get('[data-folder-search-hit-id="strategy"]').text()).toContain('Strategy')
    expect(wrapper.get('[data-folder-search-hit-id="strategy"]').text()).toContain('Views')

    await wrapper.get('[data-folder-search-hit-id="strategy"] input').setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([['strategy']])
  })

  it('shows empty search state without the lazy tree rows', () => {
    const views = folder('views', 'Views')
    searchState.query.value = 'missing'
    searchState.hits.value = []

    const wrapper = mountPicker({
      visibleRows: [{ node: views, depth: 0 }],
      scopes: new Map([['root', loadedScope([views])]]),
    })

    expect(wrapper.text()).toContain('models.diagramCopy.noFolderSearchResults')
    expect(wrapper.find('.diagram-copy-folder-picker__name').exists()).toBe(false)
  })

  describe('placement rules', () => {
    const withAttrs = (node: NodeResponse, attrs: Record<string, unknown>): NodeResponse =>
      ({ ...node, attrs: JSON.stringify(attrs) }) as NodeResponse

    const syncTree = () => {
      const views = folder('views', 'Views')
      const report = folder('report', 'Reports', false)
      const locked = withAttrs(folder('locked', 'Locked', false), {
        typeProperties: { noDiagrams: true },
      })
      const other = folder('other', 'Other')
      const otherChild = folder('other-child', 'Other child', false)
      return {
        visibleRows: [
          { node: views, depth: 0 },
          { node: report, depth: 1 },
          { node: locked, depth: 1 },
          { node: other, depth: 0 },
          { node: otherChild, depth: 1 },
        ],
        scopes: new Map([['root', loadedScope([views, other])]]),
      }
    }

    const radio = (wrapper: ReturnType<typeof mountPicker>, id: string) =>
      wrapper.find(`input[type="radio"][value="${id}"]`)

    it('hides the root option for a sync-managed model', () => {
      const wrapper = mountPicker({ ...syncTree(), syncManaged: true, viewsFolderId: 'views' })
      expect(wrapper.find('.diagram-copy-folder-picker__row--root').exists()).toBe(false)
    })

    it('disables rows outside the Views branch and noDiagrams rows, keeps Views rows selectable', () => {
      const wrapper = mountPicker({ ...syncTree(), syncManaged: true, viewsFolderId: 'views' })
      expect(radio(wrapper, 'views').attributes('disabled')).toBeUndefined()
      expect(radio(wrapper, 'report').attributes('disabled')).toBeUndefined()
      expect(radio(wrapper, 'locked').attributes('disabled')).toBeDefined()
      expect(radio(wrapper, 'other').attributes('disabled')).toBeDefined()
      expect(radio(wrapper, 'other-child').attributes('disabled')).toBeDefined()
    })

    it('keeps the root option and every non-noDiagrams row for a non-sync model', () => {
      const wrapper = mountPicker({ ...syncTree() })
      expect(wrapper.find('.diagram-copy-folder-picker__row--root').exists()).toBe(true)
      expect(radio(wrapper, 'other').attributes('disabled')).toBeUndefined()
      expect(radio(wrapper, 'report').attributes('disabled')).toBeUndefined()
      expect(radio(wrapper, 'locked').attributes('disabled')).toBeDefined()
    })

    it('applies the Views filter to search hits by loaded parent, leaves unknown ones selectable', () => {
      searchState.query.value = 'x'
      searchState.hits.value = [
        { id: 'h-out', name: 'Out', parentId: 'other', pathNames: null, breadcrumb: null },
        { id: 'h-in', name: 'In', parentId: 'views', pathNames: null, breadcrumb: null },
        {
          id: 'h-unknown',
          name: 'Unknown',
          parentId: 'not-loaded',
          pathNames: null,
          breadcrumb: null,
        },
      ]
      const wrapper = mountPicker({ ...syncTree(), syncManaged: true, viewsFolderId: 'views' })
      expect(radio(wrapper, 'h-out').attributes('disabled')).toBeDefined()
      expect(radio(wrapper, 'h-in').attributes('disabled')).toBeUndefined()
      expect(radio(wrapper, 'h-unknown').attributes('disabled')).toBeUndefined()
    })
  })
})
