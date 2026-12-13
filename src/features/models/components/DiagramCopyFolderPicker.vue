<script setup lang="ts">
import { computed, toRef } from 'vue'
import type { NodeResponse } from '@/types/api'
import { useI18n } from 'vue-i18n'
import SearchInput from '@/components/forms/SearchInput.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import { useFolderSearch } from '../composables/useFolderSearch'
import type { useLazyFolderTree } from '../composables/useLazyFolderTree'
import type { TreeParentScope } from '../types'
import { isNoDiagramsAttrs } from '../utils/modelSyncConfig'

const props = defineProps<{
  modelValue: string | null
  modelId: string
  folderTree: ReturnType<typeof useLazyFolderTree>
  /** Target model is sync-managed: root is not allowed, only the Views branch. */
  syncManaged?: boolean
  viewsFolderId?: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string | null]
}>()

const { t } = useI18n()
const {
  query: folderSearchQuery,
  hits: folderSearchHits,
  loading: folderSearchLoading,
  error: folderSearchError,
  retry: retryFolderSearch,
} = useFolderSearch(toRef(props, 'modelId'))
const searchActive = computed(() => folderSearchQuery.value.trim().length > 0)

const folderScope = (nodeId: string): TreeParentScope => ({ kind: 'node', nodeId })
const folderScopeState = (scope: TreeParentScope) =>
  props.folderTree.scopes.value.get(scope.kind === 'root' ? 'root' : `node:${scope.nodeId}`)

function depthStyle(depth: number): Record<string, string> {
  return { '--tree-depth': String(depth) }
}

function isExpanded(nodeId: string): boolean {
  return folderScopeState(folderScope(nodeId))?.expanded === true
}

/** Status row only when there is content (loading / error / load-more) — empty expanded shells leave a gap. */
function folderStatusKind(nodeId: string): 'loading' | 'error' | 'hasMore' | null {
  if (!isExpanded(nodeId)) return null
  const state = folderScopeState(folderScope(nodeId))
  if (!state) return null
  if (state.loading) return 'loading'
  if (state.error) return 'error'
  if (state.hasMore) return 'hasMore'
  return null
}

const restrictToViews = computed(() => props.syncManaged === true && !!props.viewsFolderId)

/** id -> loaded node, and id -> "inside Views branch" for every visible tree row. */
const loadedFolders = computed(() => {
  const nodes = new Map<string, NodeResponse>()
  const inViews = new Map<string, boolean>()
  const stack: boolean[] = []
  for (const row of props.folderTree.visibleRows.value) {
    const parentInside = row.depth > 0 ? (stack[row.depth - 1] ?? false) : false
    const inside = row.node.id === props.viewsFolderId || parentInside
    stack[row.depth] = inside
    stack.length = row.depth + 1
    nodes.set(row.node.id, row.node)
    inViews.set(row.node.id, inside)
  }
  return { nodes, inViews }
})

type FolderBlock = 'outsideViews' | 'noDiagrams' | null

function rowBlock(node: NodeResponse): FolderBlock {
  if (isNoDiagramsAttrs(node.attrs)) return 'noDiagrams'
  if (restrictToViews.value && loadedFolders.value.inViews.get(node.id) === false) {
    return 'outsideViews'
  }
  return null
}

/** Search hits have no attrs: decide only when the hit or its parent is a loaded tree row. */
function hitBlock(hit: { id: string; parentId?: string | null }): FolderBlock {
  const loaded = loadedFolders.value.nodes.get(hit.id)
  if (loaded) return rowBlock(loaded)
  if (!restrictToViews.value || hit.parentId == null) return null
  if (hit.parentId === props.viewsFolderId) return null
  return loadedFolders.value.inViews.get(hit.parentId) === false ? 'outsideViews' : null
}

function blockTitle(block: FolderBlock): string | undefined {
  if (block === 'noDiagrams') return t('models.diagramCopy.folderNoDiagrams')
  if (block === 'outsideViews') return t('models.diagramCopy.folderOutsideViews')
  return undefined
}

function selectFolder(folderId: string | null): void {
  emit('update:modelValue', folderId)
}
</script>

<template>
  <fieldset class="diagram-copy-folder-picker">
    <legend>{{ t('models.diagramCopy.folder') }}</legend>

    <SearchInput
      v-model="folderSearchQuery"
      class="diagram-copy-folder-picker__search"
      compact
      :placeholder="t('models.diagramCopy.searchFolders')"
    />

    <label
      v-if="!syncManaged"
      class="diagram-copy-folder-picker__row diagram-copy-folder-picker__row--root"
    >
      <input
        :checked="modelValue === null"
        type="radio"
        name="diagram-copy-folder"
        :value="null"
        @change="selectFolder(null)"
      />
      <UiIcon name="folder_open" class="diagram-copy-folder-picker__icon" />
      <span>{{ t('models.diagramCopy.rootFolder') }}</span>
    </label>

    <p v-if="syncManaged" class="diagram-copy-folder-picker__hint">
      {{ t('models.diagramCopy.syncManagedHint') }}
    </p>

    <template v-if="searchActive">
      <div
        v-if="folderSearchLoading"
        class="diagram-copy-folder-picker__status"
        role="status"
        aria-live="polite"
      >
        {{ t('models.treeSearchLoading') }}
      </div>

      <div
        v-else-if="folderSearchError"
        class="diagram-copy-folder-picker__status diagram-copy-folder-picker__status--error"
        role="alert"
        aria-live="assertive"
      >
        <span>{{ t('models.treeSearchError') }}</span>
        <button type="button" class="btn btn--secondary" @click="retryFolderSearch()">
          {{ t('common.retry') }}
        </button>
      </div>

      <template v-else-if="folderSearchHits.length > 0">
        <label
          v-for="hit in folderSearchHits"
          :key="hit.id"
          class="diagram-copy-folder-picker__row diagram-copy-folder-picker__hit"
          :class="{
            'diagram-copy-folder-picker__row--selected': modelValue === hit.id,
            'diagram-copy-folder-picker__row--disabled': hitBlock(hit) !== null,
          }"
          :title="blockTitle(hitBlock(hit))"
          :data-folder-search-hit-id="hit.id"
        >
          <input
            :checked="modelValue === hit.id"
            :disabled="hitBlock(hit) !== null"
            type="radio"
            name="diagram-copy-folder"
            :value="hit.id"
            @change="selectFolder(hit.id)"
          />
          <UiIcon name="folder" class="diagram-copy-folder-picker__icon" />
          <span class="diagram-copy-folder-picker__hit-text">
            <span class="diagram-copy-folder-picker__name">{{ hit.name }}</span>
            <span
              v-if="hit.breadcrumb"
              class="diagram-copy-folder-picker__breadcrumb"
              :aria-label="t('models.searchHitPath', { path: hit.breadcrumb })"
            >
              {{ hit.breadcrumb }}
            </span>
          </span>
        </label>
      </template>

      <p v-else class="diagram-copy-folder-picker__hint">
        {{ t('models.diagramCopy.noFolderSearchResults') }}
      </p>
    </template>

    <div
      v-else-if="folderScopeState({ kind: 'root' })?.loading"
      class="diagram-copy-folder-picker__status"
      role="status"
      aria-live="polite"
    >
      {{ t('models.diagramCopy.loadingFolders') }}
    </div>

    <div
      v-else-if="folderScopeState({ kind: 'root' })?.error"
      class="diagram-copy-folder-picker__status diagram-copy-folder-picker__status--error"
      role="alert"
      aria-live="assertive"
    >
      <span>{{ folderScopeState({ kind: 'root' })?.error }}</span>
      <button type="button" class="btn btn--secondary" @click="folderTree.retry({ kind: 'root' })">
        {{ t('common.retry') }}
      </button>
    </div>

    <template v-else>
      <template v-for="row in folderTree.visibleRows.value" :key="row.node.id">
        <div
          class="diagram-copy-folder-picker__row"
          :class="{
            'diagram-copy-folder-picker__row--selected': modelValue === row.node.id,
            'diagram-copy-folder-picker__row--disabled': rowBlock(row.node) !== null,
          }"
          :style="depthStyle(row.depth)"
        >
          <button
            v-if="row.node.hasChildren !== false"
            type="button"
            class="diagram-copy-folder-picker__toggle"
            :aria-label="
              t(
                isExpanded(row.node.id)
                  ? 'models.diagramCopy.collapseFolder'
                  : 'models.diagramCopy.expandFolder'
              )
            "
            :aria-expanded="isExpanded(row.node.id)"
            @click="folderTree.toggleFolder(row.node.id)"
          >
            <UiIcon :name="isExpanded(row.node.id) ? 'expand_more' : 'chevron_right'" />
          </button>
          <span v-else class="diagram-copy-folder-picker__toggle-spacer" aria-hidden="true" />

          <label class="diagram-copy-folder-picker__choice" :title="blockTitle(rowBlock(row.node))">
            <input
              :checked="modelValue === row.node.id"
              :disabled="rowBlock(row.node) !== null"
              type="radio"
              name="diagram-copy-folder"
              :value="row.node.id"
              @change="selectFolder(row.node.id)"
            />
            <UiIcon name="folder" class="diagram-copy-folder-picker__icon" />
            <span class="diagram-copy-folder-picker__name">{{ row.node.name }}</span>
          </label>
        </div>

        <div
          v-if="folderStatusKind(row.node.id)"
          class="diagram-copy-folder-picker__status"
          :style="depthStyle(row.depth + 1)"
        >
          <span
            v-if="folderStatusKind(row.node.id) === 'loading'"
            role="status"
            aria-live="polite"
          >
            {{ t('models.diagramCopy.loadingFolders') }}
          </span>
          <template v-else-if="folderStatusKind(row.node.id) === 'error'">
            <span role="alert" aria-live="assertive">
              {{ folderScopeState(folderScope(row.node.id))?.error }}
            </span>
            <button
              type="button"
              class="btn btn--secondary"
              @click="folderTree.retry(folderScope(row.node.id))"
            >
              {{ t('common.retry') }}
            </button>
          </template>
          <button
            v-else
            type="button"
            class="btn btn--secondary"
            @click="folderTree.loadMore(folderScope(row.node.id))"
          >
            {{ t('models.diagramCopy.loadMoreFolders') }}
          </button>
        </div>
      </template>

      <p v-if="folderTree.visibleRows.value.length === 0" class="diagram-copy-folder-picker__hint">
        {{ t('models.diagramCopy.noFolders') }}
      </p>

      <button
        v-if="
          folderScopeState({ kind: 'root' })?.hasMore && !folderScopeState({ kind: 'root' })?.error
        "
        type="button"
        class="btn btn--secondary diagram-copy-folder-picker__load-more"
        @click="folderTree.loadMore({ kind: 'root' })"
      >
        {{ t('models.diagramCopy.loadMoreFolders') }}
      </button>
    </template>
  </fieldset>
</template>

<style scoped>
.diagram-copy-folder-picker {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 280px;
  margin: 0;
  padding: 8px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.diagram-copy-folder-picker legend {
  padding: 0 4px;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}

.diagram-copy-folder-picker__search {
  max-width: none;
  margin: 0 0 4px;
}

.diagram-copy-folder-picker__row {
  display: flex;
  gap: 4px;
  align-items: center;
  min-height: 32px;
  padding: 2px 6px 2px calc(var(--tree-depth, 0) * 16px + 6px);
  border-radius: 6px;
}

.diagram-copy-folder-picker__row--root {
  padding-left: 6px;
}

.diagram-copy-folder-picker__row--selected {
  background: var(--primary-soft);
}

.diagram-copy-folder-picker__row--disabled {
  opacity: 0.5;
}

.diagram-copy-folder-picker__row--disabled .diagram-copy-folder-picker__choice,
.diagram-copy-folder-picker__row--disabled.diagram-copy-folder-picker__hit {
  cursor: not-allowed;
}

.diagram-copy-folder-picker__hit {
  padding-left: 6px;
  cursor: pointer;
}

.diagram-copy-folder-picker__hit-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.diagram-copy-folder-picker__breadcrumb {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diagram-copy-folder-picker__choice {
  display: flex;
  flex: 1;
  gap: 8px;
  align-items: center;
  min-width: 0;
  cursor: pointer;
}

.diagram-copy-folder-picker__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diagram-copy-folder-picker__icon {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  color: var(--text-muted);
}

.diagram-copy-folder-picker__toggle {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.diagram-copy-folder-picker__toggle:hover {
  background: var(--surface-muted);
  color: var(--base-text);
}

.diagram-copy-folder-picker__toggle-spacer {
  flex-shrink: 0;
  width: 24px;
}

.diagram-copy-folder-picker__status {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 28px;
  padding: 2px 6px 6px calc(var(--tree-depth, 0) * 16px + 30px);
  color: var(--text-muted);
  font-size: 12px;
}

.diagram-copy-folder-picker__status--error {
  color: var(--danger);
}

.diagram-copy-folder-picker__hint {
  margin: 4px 6px 0;
  color: var(--text-muted);
  font-size: 12px;
}

.diagram-copy-folder-picker__load-more {
  align-self: flex-start;
  margin: 6px 0 0 6px;
}
</style>
