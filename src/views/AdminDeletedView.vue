<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiDelete, apiGet, apiPost } from '@/composables/useApi'
import AppAlert from '@/components/ui/AppAlert.vue'
import AppTooltip from '@/components/ui/AppTooltip.vue'
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue'
import AdminTableShell from '@/components/admin/AdminTableShell.vue'
import EntityDeleteModal from '@/components/modals/EntityDeleteModal.vue'
import type { DiagramTrashItem, NodeShapeResponse, OwnedTypeResponse } from '@/types/api'
import type { ModelData, NotationData, PaginatedResponse } from '@/types/entities'
import { formatDate } from '@/utils/formatDate'
import { paginatedContent } from '@/utils/paginatedResponse'

type TrashKind = 'model' | 'notation' | 'nodeType' | 'linkType' | 'shape' | 'diagram'

type PendingDelete = {
  kind: TrashKind
  id: string
  name: string
  version?: string
}

type NamedTrashItem = {
  id: string
  name: string
  version?: string
  updatedAt?: string | null
}

const { t, locale } = useI18n()

const deletedModels = ref<ModelData[]>([])
const deletedNotations = ref<NotationData[]>([])
const deletedNodeTypes = ref<OwnedTypeResponse[]>([])
const deletedLinkTypes = ref<OwnedTypeResponse[]>([])
const deletedShapes = ref<NodeShapeResponse[]>([])
const deletedDiagrams = ref<DiagramTrashItem[]>([])
const loadingModels = ref(false)
const loadingNotations = ref(false)
const loadingNodeTypes = ref(false)
const loadingLinkTypes = ref(false)
const loadingShapes = ref(false)
const loadingDiagrams = ref(false)
const deletingId = ref<string | null>(null)
const restoringId = ref<string | null>(null)
const errorMessage = ref<string | null>(null)
const successMessage = ref<string | null>(null)
const pendingDelete = ref<PendingDelete | null>(null)
const deleteError = ref<string | null>(null)

const PAGE_SIZE = 50

const activeTab = ref<TrashKind>('model')

const countByKind = computed<Record<TrashKind, number>>(() => ({
  model: deletedModels.value.length,
  notation: deletedNotations.value.length,
  nodeType: deletedNodeTypes.value.length,
  linkType: deletedLinkTypes.value.length,
  shape: deletedShapes.value.length,
  diagram: deletedDiagrams.value.length,
}))

const loadingByKind = computed<Record<TrashKind, boolean>>(() => ({
  model: loadingModels.value,
  notation: loadingNotations.value,
  nodeType: loadingNodeTypes.value,
  linkType: loadingLinkTypes.value,
  shape: loadingShapes.value,
  diagram: loadingDiagrams.value,
}))

const tabs = computed(() => [
  { kind: 'model' as const, label: 'adminDeleted.deletedModels' },
  { kind: 'notation' as const, label: 'adminDeleted.deletedNotations' },
  { kind: 'nodeType' as const, label: 'adminDeleted.deletedNodeTypes' },
  { kind: 'linkType' as const, label: 'adminDeleted.deletedLinkTypes' },
  { kind: 'shape' as const, label: 'adminDeleted.deletedShapes' },
  { kind: 'diagram' as const, label: 'adminDeleted.deletedDiagrams' },
])

const totalDeleted = computed(
  () =>
    deletedModels.value.length +
    deletedNotations.value.length +
    deletedNodeTypes.value.length +
    deletedLinkTypes.value.length +
    deletedShapes.value.length +
    deletedDiagrams.value.length,
)

const entityLabelByKind: Record<TrashKind, string> = {
  model: 'models.entityLabelAccusative',
  notation: 'notations.entityLabelAccusative',
  nodeType: 'adminDeleted.entityNodeType',
  linkType: 'adminDeleted.entityLinkType',
  shape: 'adminDeleted.entityShape',
  diagram: 'adminDeleted.entityDiagram',
}

const permanentPathByKind: Record<TrashKind, (id: string) => string> = {
  model: id => `/models/${id}/permanent`,
  notation: id => `/notations/${id}/permanent`,
  nodeType: id => `/node-types/${id}/permanent`,
  linkType: id => `/link-types/${id}/permanent`,
  shape: id => `/node-shapes/${id}/permanent`,
  diagram: id => `/diagrams/${id}/permanent`,
}

const pendingEntityLabel = computed(() => {
  if (!pendingDelete.value) return ''
  return t(entityLabelByKind[pendingDelete.value.kind])
})

const pendingEntityName = computed(() => {
  if (!pendingDelete.value) return ''
  const { name, version } = pendingDelete.value
  return version ? `${name} v${version}` : name
})

async function loadDeletedList<T>(
  path: string,
  loading: { value: boolean },
  target: { value: T[] },
): Promise<void> {
  loading.value = true
  const result = await apiGet<PaginatedResponse<T>>(
    `${path}?page=0&size=${PAGE_SIZE}&sort=updatedAt,desc`,
  )
  loading.value = false
  target.value = result.success ? paginatedContent(result.data) : []
}

const loadAll = (): void => {
  errorMessage.value = null
  successMessage.value = null
  void loadDeletedList('/models/deleted', loadingModels, deletedModels)
  void loadDeletedList('/notations/deleted', loadingNotations, deletedNotations)
  void loadDeletedList('/node-types/deleted', loadingNodeTypes, deletedNodeTypes)
  void loadDeletedList('/link-types/deleted', loadingLinkTypes, deletedLinkTypes)
  void loadDeletedList('/node-shapes/deleted', loadingShapes, deletedShapes)
  void loadDeletedList('/diagrams/deleted', loadingDiagrams, deletedDiagrams)
}

const openDelete = (kind: TrashKind, item: NamedTrashItem): void => {
  errorMessage.value = null
  successMessage.value = null
  deleteError.value = null
  pendingDelete.value = {
    kind,
    id: item.id,
    name: item.name,
    version: item.version,
  }
}

const closeDeleteModal = (): void => {
  if (deletingId.value) return
  pendingDelete.value = null
  deleteError.value = null
}

const removeFromList = (kind: TrashKind, id: string): void => {
  switch (kind) {
    case 'model':
      deletedModels.value = deletedModels.value.filter(m => m.id !== id)
      break
    case 'notation':
      deletedNotations.value = deletedNotations.value.filter(n => n.id !== id)
      break
    case 'nodeType':
      deletedNodeTypes.value = deletedNodeTypes.value.filter(n => n.id !== id)
      break
    case 'linkType':
      deletedLinkTypes.value = deletedLinkTypes.value.filter(n => n.id !== id)
      break
    case 'shape':
      deletedShapes.value = deletedShapes.value.filter(s => s.id !== id)
      break
    case 'diagram':
      deletedDiagrams.value = deletedDiagrams.value.filter(d => d.id !== id)
      break
  }
}

const confirmPermanentDelete = async (): Promise<void> => {
  const target = pendingDelete.value
  if (!target) return

  deletingId.value = target.id
  deleteError.value = null
  errorMessage.value = null

  const result = await apiDelete<void>(permanentPathByKind[target.kind](target.id))
  deletingId.value = null

  if (result.success) {
    removeFromList(target.kind, target.id)
    pendingDelete.value = null
    successMessage.value = t('adminDeleted.deletedSuccess')
    return
  }

  if (result.error.status === 409) {
    if (target.kind === 'notation') {
      deleteError.value = t('adminDeleted.deleteConflictActiveModels')
    } else if (target.kind === 'nodeType') {
      deleteError.value = t('adminDeleted.deleteConflictNodeType')
    } else if (target.kind === 'linkType') {
      deleteError.value = t('adminDeleted.deleteConflictLinkType')
    } else {
      deleteError.value = result.error.message
    }
  } else {
    deleteError.value = result.error.message
  }
}

const restoreDiagram = async (item: DiagramTrashItem): Promise<void> => {
  restoringId.value = item.id
  errorMessage.value = null
  successMessage.value = null
  const result = await apiPost<void>(`/diagrams/${item.id}/restore`, {})
  restoringId.value = null
  if (result.success) {
    removeFromList('diagram', item.id)
    successMessage.value = t('adminDeleted.restoreSuccess')
  } else {
    errorMessage.value = result.error.message
  }
}

const nowMs = ref(Date.now())
let purgeTimer: ReturnType<typeof setInterval> | null = null

/** Зависимости, блокирующие автоудаление: комментарии, избранное, публичные ссылки. */
const hasPurgeBlockers = (d: DiagramTrashItem): boolean => {
  const deps = d.dependencies
  return !!deps && (deps.comments > 0 || deps.favorites > 0 || deps.previewLinks > 0)
}

const dependenciesText = (d: DiagramTrashItem): string => {
  const deps = d.dependencies
  if (!deps) return ''
  const parts: string[] = []
  if (deps.comments > 0) parts.push(t('adminDeleted.depsComments', { n: deps.comments }))
  if (deps.favorites > 0) parts.push(t('adminDeleted.depsFavorites', { n: deps.favorites }))
  if (deps.previewLinks > 0) parts.push(t('adminDeleted.depsShareLinks', { n: deps.previewLinks }))
  return parts.join(' · ')
}

const purgeCountdown = (item: DiagramTrashItem): string => {
  if (!item.purgeAt) return '—'
  const remainingMs = new Date(item.purgeAt).getTime() - nowMs.value
  if (remainingMs <= 0) return t('adminDeleted.purgeOnNextRun')
  const minutes = Math.max(Math.floor(remainingMs / 60_000), 1)
  const days = Math.floor(minutes / (24 * 60))
  const hours = Math.floor((minutes % (24 * 60)) / 60)
  const mins = minutes % 60
  if (days > 0) return t('adminDeleted.purgeInDaysHours', { d: days, h: hours })
  if (hours > 0) return t('adminDeleted.purgeInHoursMinutes', { h: hours, m: mins })
  return t('adminDeleted.purgeInMinutes', { m: mins })
}

onMounted(() => {
  loadAll()
  purgeTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 30_000)
})

onBeforeUnmount(() => {
  if (purgeTimer) clearInterval(purgeTimer)
})
</script>

<template>
  <div class="ad">
    <AdminPageHeader :title="t('adminDeleted.title')" :subtitle="t('adminDeleted.subtitle')">
      <template v-if="totalDeleted > 0" #badge>
        <div class="ad__counter">{{ totalDeleted }}</div>
      </template>
    </AdminPageHeader>

    <AppAlert v-if="errorMessage" type="error" :message="errorMessage" />
    <AppAlert v-if="successMessage" type="success" :message="successMessage" />

    <div class="ad-tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.kind"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.kind"
        class="ad-tabs__tab"
        :class="{ 'ad-tabs__tab--active': activeTab === tab.kind }"
        @click="activeTab = tab.kind"
      >
        {{ t(tab.label) }}
        <span v-if="countByKind[tab.kind] > 0" class="ad-tabs__count">
          {{ countByKind[tab.kind] }}
        </span>
      </button>
    </div>

    <section v-if="activeTab === 'model'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.model"
        :empty="countByKind.model === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyModels')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.version') }}</th>
            <th>{{ t('adminDeleted.updated') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="m in deletedModels"
            :key="m.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === m.id }"
          >
            <td class="ad-table__name">{{ m.name }}</td>
            <td>
              <span class="ad-version">{{ m.version }}</span>
            </td>
            <td class="ad-table__date">{{ formatDate(m.updatedAt, locale, false) }}</td>
            <td class="ad-table__action">
              <button
                type="button"
                class="ad-btn-delete"
                :disabled="deletingId === m.id"
                @click="openDelete('model', m)"
              >
                {{ t('adminDeleted.deletePermanently') }}
              </button>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <section v-else-if="activeTab === 'notation'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.notation"
        :empty="countByKind.notation === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyNotations')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.version') }}</th>
            <th>{{ t('adminDeleted.updated') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="n in deletedNotations"
            :key="n.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === n.id }"
          >
            <td class="ad-table__name">{{ n.name }}</td>
            <td>
              <span class="ad-version">{{ n.version }}</span>
            </td>
            <td class="ad-table__date">{{ formatDate(n.updatedAt, locale, false) }}</td>
            <td class="ad-table__action">
              <button
                type="button"
                class="ad-btn-delete"
                :disabled="deletingId === n.id"
                @click="openDelete('notation', n)"
              >
                {{ t('adminDeleted.deletePermanently') }}
              </button>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <section v-else-if="activeTab === 'nodeType'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.nodeType"
        :empty="countByKind.nodeType === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyNodeTypes')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.updated') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="item in deletedNodeTypes"
            :key="item.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === item.id }"
          >
            <td class="ad-table__name">{{ item.name }}</td>
            <td class="ad-table__date">{{ formatDate(item.updatedAt, locale, false) }}</td>
            <td class="ad-table__action">
              <button
                type="button"
                class="ad-btn-delete"
                :disabled="deletingId === item.id"
                @click="openDelete('nodeType', item)"
              >
                {{ t('adminDeleted.deletePermanently') }}
              </button>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <section v-else-if="activeTab === 'linkType'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.linkType"
        :empty="countByKind.linkType === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyLinkTypes')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.updated') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="item in deletedLinkTypes"
            :key="item.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === item.id }"
          >
            <td class="ad-table__name">{{ item.name }}</td>
            <td class="ad-table__date">{{ formatDate(item.updatedAt, locale, false) }}</td>
            <td class="ad-table__action">
              <button
                type="button"
                class="ad-btn-delete"
                :disabled="deletingId === item.id"
                @click="openDelete('linkType', item)"
              >
                {{ t('adminDeleted.deletePermanently') }}
              </button>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <section v-else-if="activeTab === 'shape'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.shape"
        :empty="countByKind.shape === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyShapes')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.updated') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="item in deletedShapes"
            :key="item.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === item.id }"
          >
            <td class="ad-table__name">{{ item.name }}</td>
            <td class="ad-table__date">{{ formatDate(item.updatedAt, locale, false) }}</td>
            <td class="ad-table__action">
              <button
                type="button"
                class="ad-btn-delete"
                :disabled="deletingId === item.id"
                @click="openDelete('shape', item)"
              >
                {{ t('adminDeleted.deletePermanently') }}
              </button>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <section v-else-if="activeTab === 'diagram'" class="ad-section">
      <AdminTableShell
        :loading="loadingByKind.diagram"
        :empty="countByKind.diagram === 0"
        :loading-text="t('adminDeleted.loading')"
        :empty-text="t('adminDeleted.emptyDiagrams')"
      >
        <template #head>
          <tr>
            <th>{{ t('adminDeleted.name') }}</th>
            <th>{{ t('adminDeleted.version') }}</th>
            <th>{{ t('adminDeleted.model') }}</th>
            <th>{{ t('adminDeleted.deleted') }}</th>
            <th>{{ t('adminDeleted.purgeAt') }}</th>
            <th></th>
          </tr>
        </template>
        <TransitionGroup tag="tbody" name="ad-row">
          <tr
            v-for="d in deletedDiagrams"
            :key="d.id"
            class="ad-table__row"
            :class="{ 'ad-table__row--busy': deletingId === d.id || restoringId === d.id }"
          >
            <td class="ad-table__name">{{ d.name }}</td>
            <td>
              <span class="ad-version">{{ d.version }}</span>
            </td>
            <td class="ad-table__date">{{ d.modelName }}</td>
            <td class="ad-table__date">{{ formatDate(d.deletedAt, locale, false) }}</td>
            <td class="ad-table__date">
              <AppTooltip
                v-if="hasPurgeBlockers(d)"
                :text="dependenciesText(d)"
                placement="top"
              >
                <span class="ad-purge-blocked" :aria-label="dependenciesText(d)">
                  {{ t('adminDeleted.purgePostponed') }}
                </span>
              </AppTooltip>
              <template v-else>{{ purgeCountdown(d) }}</template>
            </td>
            <td class="ad-table__action">
              <div class="ad-actions">
                <button
                  type="button"
                  class="ad-btn-restore"
                  :disabled="restoringId === d.id || deletingId === d.id"
                  @click="restoreDiagram(d)"
                >
                  {{ t('adminDeleted.restore') }}
                </button>
                <button
                  type="button"
                  class="ad-btn-delete"
                  :disabled="deletingId === d.id || restoringId === d.id"
                  @click="openDelete('diagram', d)"
                >
                  {{ t('adminDeleted.deletePermanently') }}
                </button>
              </div>
            </td>
          </tr>
        </TransitionGroup>
      </AdminTableShell>
    </section>

    <EntityDeleteModal
      v-if="pendingDelete"
      :title="t('adminDeleted.deletePermanently')"
      :entity-label="pendingEntityLabel"
      :entity-name="pendingEntityName"
      :is-deleting="deletingId === pendingDelete.id"
      :error="deleteError"
      :confirm-label="t('adminDeleted.deletePermanently')"
      @close="closeDeleteModal"
      @confirm="confirmPermanentDelete"
    />
  </div>
</template>

<style scoped>
.ad {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.ad__counter {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.ad-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  background: var(--surface-muted);
  border: 1px solid var(--surface-strong);
  border-radius: 12px;
}

.ad-tabs__tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  color: var(--text-muted);
  background: transparent;
  border: none;
  border-radius: 9px;
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}

.ad-tabs__tab:hover {
  color: var(--base-text);
  background: var(--surface-strong);
}

.ad-tabs__tab--active {
  color: var(--base-text);
  background: var(--surface);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
}

.ad-tabs__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: 9px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.ad-tabs__tab--active .ad-tabs__count {
  background: var(--danger-soft);
}

.ad-section {
  display: flex;
  flex-direction: column;
}

.ad-table__row--busy {
  opacity: 0.45;
  pointer-events: none;
}

.ad-table__name {
  font-size: 13px;
  font-weight: 500;
  color: var(--base-text);
}

.ad-table__date {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ad-table__action {
  text-align: right;
  white-space: nowrap;
}

.ad-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.ad-version {
  display: inline-block;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  background: var(--surface-strong);
  border-radius: 5px;
  letter-spacing: 0.02em;
}

.ad-purge-blocked {
  font-size: 12px;
  font-weight: 600;
  color: var(--warning);
  cursor: help;
  white-space: nowrap;
}

.ad-btn-restore {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  color: var(--success);
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);
  border-radius: 7px;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
}

.ad-btn-restore:hover:not(:disabled) {
  background: color-mix(in srgb, var(--success) 8%, transparent);
  border-color: color-mix(in srgb, var(--success) 45%, transparent);
}

.ad-btn-restore:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ad-btn-delete {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  color: var(--danger);
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  border-radius: 7px;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
}

.ad-btn-delete:hover:not(:disabled) {
  background: var(--danger-soft);
  border-color: color-mix(in srgb, var(--danger) 45%, transparent);
}

.ad-btn-delete:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ad-row-enter-active {
  transition: all 0.25s ease;
}

.ad-row-leave-active {
  transition: all 0.2s ease;
}

.ad-row-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

.ad-row-leave-to {
  opacity: 0;
}
</style>
