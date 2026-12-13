<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/modals/BaseModal.vue'
import { formatDate } from '@/utils/formatDate'
import { modelDraftChangeKey, type ModelDraftChange } from '../utils/modelDraftChanges'

const props = defineProps<{
  modelName: string
  savedAt: number
  changes: ModelDraftChange[]
}>()

const emit = defineEmits<{
  close: []
  restore: [change: ModelDraftChange]
  discard: [change: ModelDraftChange]
}>()

const { t, locale } = useI18n()

const title = computed(() =>
  props.changes.length > 1 ? t('models.draftTitleMany') : t('models.draftTitle')
)

const savedAtLabel = computed(() => formatDate(new Date(props.savedAt).toISOString(), locale.value))

function kindLabel(change: ModelDraftChange): string {
  if (change.kind === 'model') return t('models.draftKindModel')
  if (change.kind === 'diagram') return t('models.draftKindDiagram')
  if (change.kind === 'node') return t('models.draftKindNode')
  return t('models.draftKindLink')
}

function statusLabel(change: ModelDraftChange): string {
  if (change.status === 'new') return t('models.draftStatusNew')
  if (change.status === 'deleted') return t('models.draftStatusDeleted')
  return t('models.draftStatusDirty')
}
</script>

<template>
  <BaseModal :title="title" max-width="640px" @close="emit('close')">
    <div class="draft-restore">
      <p class="draft-restore__summary">
        {{ t('models.draftSummary', { name: modelName, time: savedAtLabel }) }}
      </p>
      <ul class="draft-restore__list" :aria-label="t('models.draftListLabel')">
        <li
          v-for="change in changes"
          :key="`${modelDraftChangeKey(change)}:${change.variant}`"
          class="draft-restore__item"
        >
          <div class="draft-restore__identity">
            <span class="draft-restore__kind">{{ kindLabel(change) }}</span>
            <span class="draft-restore__name">{{ change.name }}</span>
            <span class="draft-restore__status">{{ statusLabel(change) }}</span>
            <small v-if="change.source">
              {{ t(`models.draftSync.${change.source}Copy`) }}
              <template v-if="change.staleBase"> · {{ t('models.draftSync.staleBase') }}</template>
              <template v-if="change.conflict && change.savedAt">
                · {{ formatDate(new Date(change.savedAt).toISOString(), locale) }}
                <template v-if="change.instanceCount != null">
                  · {{ t('models.draftSync.blocks', { count: change.instanceCount }) }}
                </template>
              </template>
            </small>
            <strong v-if="change.checking">{{ t('models.draftSync.checking') }}</strong>
            <strong v-else-if="change.locked">{{ t('models.draftSync.locked') }}</strong>
            <strong v-else-if="change.dependsOnChoice">{{
              t('models.draftSync.chooseDependency')
            }}</strong>
            <strong v-else-if="change.modelConflict">{{
              t('models.draftSync.modelConflict')
            }}</strong>
            <strong v-else-if="change.conflict">{{ t('models.draftSync.divergent') }}</strong>
          </div>
          <div class="draft-restore__actions">
            <button
              type="button"
              class="btn btn--secondary btn--sm"
              @click="emit('discard', change)"
            >
              {{ t('models.draftUseServer') }}
            </button>
            <button
              type="button"
              :disabled="change.checking || change.locked || change.dependsOnChoice"
              class="btn btn--primary btn--sm"
              @click="emit('restore', change)"
            >
              {{ t('models.draftRestore') }}
            </button>
          </div>
        </li>
      </ul>
    </div>
    <template #footer>
      <button type="button" class="btn btn--secondary" @click="emit('close')">
        {{ t('models.draftDecideLater') }}
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.draft-restore__summary {
  margin: 0 0 16px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-muted);
}

.draft-restore__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: min(50vh, 420px);
  overflow: auto;
}

.draft-restore__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

.draft-restore__identity {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.draft-restore__kind {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.4;
}

.draft-restore__name {
  color: var(--base-text);
  font-size: 14px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.draft-restore__status {
  color: var(--text-subtle);
  font-size: 12px;
}

.draft-restore__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}
</style>
