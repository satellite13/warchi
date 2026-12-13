<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiGet } from '@/composables/useApi'
import AppAlert from '@/components/ui/AppAlert.vue'
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue'
import AdminTableShell from '@/components/admin/AdminTableShell.vue'
import type { AuditLogItem } from '@/types/api'
import { formatDate } from '@/utils/formatDate'

type AuditListResponse = {
  items: AuditLogItem[]
  total: number
  page: number
  size: number
}

const { t, locale } = useI18n()

const PAGE_SIZE = 25

const entries = ref<AuditLogItem[]>([])
const loading = ref(false)
const errorMessage = ref<string | null>(null)
const page = ref(0)
const total = ref(0)
const totalPages = computed(() => Math.max(Math.ceil(total.value / PAGE_SIZE), 1))
const expandedId = ref<string | null>(null)

const entityFilter = ref('')
const operationFilter = ref('')
const emailFilter = ref('')
const rowIdFilter = ref('')
const fromFilter = ref('')
const toFilter = ref('')

const entityOptions = [
  'diagrams',
  'models',
  'notations',
  'nodes',
  'links',
  'node_types',
  'link_types',
  'node_shapes',
  'components',
  'relations',
  'relation_rules',
  'users',
  'files',
  'document_refs',
  'resource_shares',
] as const

const entityKeyByTable: Record<string, string> = {
  diagrams: 'admin.audit.entity.diagrams',
  models: 'admin.audit.entity.models',
  notations: 'admin.audit.entity.notations',
  nodes: 'admin.audit.entity.nodes',
  links: 'admin.audit.entity.links',
  node_types: 'admin.audit.entity.nodeTypes',
  link_types: 'admin.audit.entity.linkTypes',
  node_shapes: 'admin.audit.entity.shapes',
  components: 'admin.audit.entity.components',
  relations: 'admin.audit.entity.relations',
  users: 'admin.audit.entity.users',
  files: 'admin.audit.entity.files',
}

const entityLabel = (tableName: string): string => {
  const key = entityKeyByTable[tableName]
  return key ? t(key) : tableName
}

const operationClass = (operation: string): string => {
  if (operation === 'INSERT') return 'aa-badge--insert'
  if (operation === 'DELETE') return 'aa-badge--delete'
  return 'aa-badge--update'
}

function buildQuery(targetPage: number): string {
  const params = new URLSearchParams()
  params.set('page', String(targetPage))
  params.set('size', String(PAGE_SIZE))
  params.set('sort', 'changedAt,desc')
  if (entityFilter.value) params.set('tableName', entityFilter.value)
  if (operationFilter.value) params.set('operation', operationFilter.value)
  if (emailFilter.value.trim()) params.set('changedByEmail', emailFilter.value.trim())
  if (rowIdFilter.value.trim()) params.set('rowId', rowIdFilter.value.trim())
  if (fromFilter.value) {
    params.set('changedFrom', new Date(`${fromFilter.value}T00:00:00`).toISOString())
  }
  if (toFilter.value) {
    params.set('changedTo', new Date(`${toFilter.value}T23:59:59.999`).toISOString())
  }
  return params.toString()
}

async function load(targetPage = 0): Promise<void> {
  loading.value = true
  errorMessage.value = null
  const result = await apiGet<AuditListResponse>(`/audit-log?${buildQuery(targetPage)}`)
  loading.value = false
  if (result.success) {
    entries.value = result.data.items
    total.value = Number(result.data.total) || 0
    page.value = Number(result.data.page) || 0
    expandedId.value = null
  } else {
    entries.value = []
    total.value = 0
    errorMessage.value = result.error.message
  }
}

const applyFilters = (): void => {
  void load(0)
}

const resetFilters = (): void => {
  entityFilter.value = ''
  operationFilter.value = ''
  emailFilter.value = ''
  rowIdFilter.value = ''
  fromFilter.value = ''
  toFilter.value = ''
  void load(0)
}

const goPrev = (): void => {
  if (page.value > 0) void load(page.value - 1)
}

const goNext = (): void => {
  if (page.value + 1 < totalPages.value) void load(page.value + 1)
}

const toggleDetails = (id: string): void => {
  expandedId.value = expandedId.value === id ? null : id
}

const prettyJson = (raw: string | null): string => {
  if (!raw) return '—'
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

const shortId = (id: string): string => id.slice(0, 8)

onMounted(() => {
  void load(0)
})
</script>

<template>
  <div class="aa">
    <AdminPageHeader :title="t('admin.audit.title')" :subtitle="t('admin.audit.subtitle')" />

    <AppAlert v-if="errorMessage" type="error" :message="errorMessage" />

    <form class="aa-filters" @submit.prevent="applyFilters">
      <label class="aa-filters__field">
        <span class="aa-filters__label">{{ t('admin.audit.entityLabel') }}</span>
        <select v-model="entityFilter" class="aa-filters__control">
          <option value=""></option>
          <option v-for="entity in entityOptions" :key="entity" :value="entity">
            {{ entityLabel(entity) }}
          </option>
        </select>
      </label>
      <label class="aa-filters__field">
        <span class="aa-filters__label">{{ t('admin.audit.operation') }}</span>
        <select v-model="operationFilter" class="aa-filters__control">
          <option value=""></option>
          <option value="INSERT">INSERT</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
        </select>
      </label>
      <label class="aa-filters__field aa-filters__field--grow">
        <span class="aa-filters__label">{{ t('admin.audit.user') }}</span>
        <input
          v-model="emailFilter"
          type="text"
          class="aa-filters__control"
          :placeholder="t('admin.audit.userPlaceholder')"
        />
      </label>
      <label class="aa-filters__field aa-filters__field--grow">
        <span class="aa-filters__label">{{ t('admin.audit.rowId') }}</span>
        <input v-model="rowIdFilter" type="text" class="aa-filters__control" placeholder="UUID" />
      </label>
      <label class="aa-filters__field">
        <span class="aa-filters__label">{{ t('admin.audit.periodFrom') }}</span>
        <input v-model="fromFilter" type="date" class="aa-filters__control" />
      </label>
      <label class="aa-filters__field">
        <span class="aa-filters__label">{{ t('admin.audit.periodTo') }}</span>
        <input v-model="toFilter" type="date" class="aa-filters__control" />
      </label>
      <div class="aa-filters__buttons">
        <button type="submit" class="aa-btn aa-btn--primary">
          {{ t('admin.audit.apply') }}
        </button>
        <button type="button" class="aa-btn" @click="resetFilters">
          {{ t('admin.audit.reset') }}
        </button>
      </div>
    </form>

    <AdminTableShell
      :loading="loading"
      :empty="entries.length === 0"
      :loading-text="t('admin.audit.loading')"
      :empty-text="t('admin.audit.empty')"
    >
      <template #head>
        <tr>
          <th>{{ t('admin.audit.time') }}</th>
          <th>{{ t('admin.audit.user') }}</th>
          <th>{{ t('admin.audit.entityLabel') }}</th>
          <th>{{ t('admin.audit.operation') }}</th>
          <th>{{ t('admin.audit.rowId') }}</th>
          <th></th>
        </tr>
      </template>
      <template v-for="entry in entries" :key="entry.id">
        <tbody class="aa-row">
          <tr class="aa-row__line">
            <td class="aa-row__date">{{ formatDate(entry.changedAt, locale) }}</td>
            <td class="aa-row__user">{{ entry.changedByEmail || entry.changedById || '—' }}</td>
            <td>{{ entityLabel(entry.tableName) }}</td>
            <td>
              <span class="aa-badge" :class="operationClass(entry.operation)">
                {{ entry.operation }}
              </span>
            </td>
            <td class="aa-row__id" :title="entry.rowId">{{ shortId(entry.rowId) }}</td>
            <td class="aa-row__action">
              <button
                type="button"
                class="aa-btn aa-btn--details"
                @click="toggleDetails(entry.id)"
              >
                {{ expandedId === entry.id ? '▲' : '▼' }} {{ t('admin.audit.details') }}
              </button>
            </td>
          </tr>
          <tr v-if="expandedId === entry.id" class="aa-row__details">
            <td colspan="6">
              <div class="aa-details">
                <div class="aa-details__col">
                  <h4 class="aa-details__title">{{ t('admin.audit.oldValues') }}</h4>
                  <pre class="aa-details__json">{{ prettyJson(entry.oldValues) }}</pre>
                </div>
                <div class="aa-details__col">
                  <h4 class="aa-details__title">{{ t('admin.audit.newValues') }}</h4>
                  <pre class="aa-details__json">{{ prettyJson(entry.newValues) }}</pre>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </template>
    </AdminTableShell>

    <div class="aa-pager">
      <button
        type="button"
        class="aa-btn"
        :disabled="page === 0 || loading"
        @click="goPrev"
      >
        ←
      </button>
      <span class="aa-pager__info">
        {{ t('admin.audit.pageOf', { page: page + 1, pages: totalPages }) }}
      </span>
      <button
        type="button"
        class="aa-btn"
        :disabled="page + 1 >= totalPages || loading"
        @click="goNext"
      >
        →
      </button>
    </div>
  </div>
</template>

<style scoped>
.aa {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.aa-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  padding: 14px 16px;
  background: var(--surface-muted);
  border: 1px solid var(--surface-strong);
  border-radius: 12px;
}

.aa-filters__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 130px;
}

.aa-filters__field--grow {
  flex: 1 1 180px;
}

.aa-filters__label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.02em;
}

.aa-filters__control {
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
  font-family: inherit;
  color: var(--base-text);
  background: var(--surface);
  border: 1px solid var(--surface-strong);
  border-radius: 8px;
}

.aa-filters__buttons {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.aa-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  color: var(--base-text);
  background: var(--surface);
  border: 1px solid var(--surface-strong);
  border-radius: 8px;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
}

.aa-btn:hover:not(:disabled) {
  background: var(--surface-muted);
}

.aa-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.aa-btn--primary {
  color: #fff;
  background: var(--primary);
  border-color: var(--primary);
}

.aa-btn--primary:hover:not(:disabled) {
  background: var(--primary-hover);
}

.aa-btn--details {
  padding: 4px 10px;
  color: var(--text-muted);
}

.aa-row__date {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.aa-row__user {
  font-size: 12px;
  color: var(--base-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 220px;
}

.aa-row__id {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.aa-row__action {
  text-align: right;
  white-space: nowrap;
}

.aa-badge {
  display: inline-block;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  border-radius: 6px;
  letter-spacing: 0.03em;
}

.aa-badge--insert {
  color: var(--success);
  background: color-mix(in srgb, var(--success) 12%, transparent);
}

.aa-badge--update {
  color: var(--warning);
  background: color-mix(in srgb, var(--warning) 14%, transparent);
}

.aa-badge--delete {
  color: var(--danger);
  background: var(--danger-soft);
}

.aa-details {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 4px 0 12px;
}

.aa-details__title {
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.02em;
}

.aa-details__json {
  margin: 0;
  max-height: 260px;
  overflow: auto;
  padding: 10px;
  font-size: 11px;
  line-height: 1.5;
  background: var(--surface-muted);
  border: 1px solid var(--surface-strong);
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

.aa-pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

.aa-pager__info {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
