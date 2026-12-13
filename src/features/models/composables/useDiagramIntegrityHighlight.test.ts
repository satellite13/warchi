import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { fetchValidationReport } from '@/features/models-validation/api'
import { useDiagramIntegrityHighlight } from './useDiagramIntegrityHighlight'

vi.mock('@/features/models-validation/api', () => ({
  fetchValidationReport: vi.fn(async () => ({
    success: true,
    data: {
      modelId: 'm',
      generatedAt: '',
      duplicateNodes: [],
      duplicateLinks: [],
      diagramIssues: [
        {
          diagramId: 'd1',
          diagramName: 'Landscape',
          issues: [
            { code: 'diagramNodeDanglingRef', level: 'error', instanceId: 'i1', message: 'raw' },
            { code: 'diagramNodeDanglingRef', level: 'error', instanceId: null, message: 'no id' },
          ],
        },
        {
          diagramId: 'd2',
          diagramName: 'Other',
          issues: [
            { code: 'diagramLinkDanglingRef', level: 'error', instanceId: 'e9', message: 'raw' },
          ],
        },
      ],
    },
  })),
}))

describe('useDiagramIntegrityHighlight', () => {
  it('keeps issues of the open diagram that have an instance id', async () => {
    const highlight = useDiagramIntegrityHighlight({
      modelId: ref('m'),
      diagramId: ref('d1'),
      enabled: ref(true),
      focusInstanceId: ref('i1'),
    })
    await highlight.load()
    expect(highlight.issues.value.map(issue => issue.instanceId)).toEqual(['i1'])
  })

  it('loads nothing when integrity mode is off', async () => {
    const enabled = ref(true)
    const highlight = useDiagramIntegrityHighlight({
      modelId: ref('m'),
      diagramId: ref('d1'),
      enabled,
      focusInstanceId: ref(null),
    })
    await highlight.load()
    expect(highlight.issues.value).toHaveLength(1)
    enabled.value = false
    await highlight.load()
    expect(highlight.issues.value).toEqual([])
  })

  it('drops a report that arrives after the diagram changed', async () => {
    let finish: (value: Awaited<ReturnType<typeof fetchValidationReport>>) => void = () => {}
    vi.mocked(fetchValidationReport).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    const diagramId = ref('d1')
    const highlight = useDiagramIntegrityHighlight({
      modelId: ref('m'),
      diagramId,
      enabled: ref(true),
      focusInstanceId: ref(null),
    })
    const pending = highlight.load()
    diagramId.value = 'd2'
    finish({
      success: true,
      data: {
        modelId: 'm',
        generatedAt: '',
        duplicateNodes: [],
        duplicateLinks: [],
        diagramIssues: [
          {
            diagramId: 'd1',
            diagramName: 'Landscape',
            issues: [
              { code: 'diagramNodeDanglingRef', level: 'error', instanceId: 'i1', message: 'raw' },
            ],
          },
        ],
      },
    })
    await pending
    expect(highlight.issues.value).toEqual([])
  })
})
