<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import UiIcon from '@/components/ui/UiIcon.vue'
import { integrityCopy } from '../diagramIntegrityCopy'
import type { DiagramIssue, DiagramIssueGroup } from '../types'

const props = defineProps<{
  group: DiagramIssueGroup
  modelId: string
}>()

const { t } = useI18n()

const expanded = ref(false)

const errorCount = computed(
  () => props.group.issues.filter(issue => issue.level === 'error').length
)
const warningCount = computed(
  () => props.group.issues.filter(issue => issue.level !== 'error').length
)

function editorQuery(instanceId?: string | null): Record<string, string> {
  const query: Record<string, string> = {
    diagramId: props.group.diagramId,
    integrity: '1',
  }
  if (instanceId) query.integrityInstance = instanceId
  return query
}

function issueTitle(issue: DiagramIssue): string {
  return integrityCopy(issue.code, t, issue.message).title
}

function levelClass(level: string): string {
  return `validation-diagram-issues__issue_level_${level === 'error' ? 'error' : 'warning'}`
}
</script>

<template>
  <div class="validation-diagram-issues">
    <div class="validation-diagram-issues__header">
      <button
        type="button"
        class="validation-diagram-issues__toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <UiIcon
          name="expand_more"
          class="validation-diagram-issues__chevron"
          :class="{ _open: expanded }"
        />
        <span class="validation-diagram-issues__name">{{ group.diagramName }}</span>
      </button>
      <div class="validation-diagram-issues__meta">
        <span
          v-if="errorCount > 0"
          class="validation-diagram-issues__count validation-diagram-issues__count_errors"
        >
          {{ t('models.validationIntegrity.errorCount', { count: errorCount }, errorCount) }}
        </span>
        <span v-if="warningCount > 0" class="validation-diagram-issues__count">
          {{ t('models.validationIntegrity.warningCount', { count: warningCount }, warningCount) }}
        </span>
        <RouterLink
          class="validation-diagram-issues__open"
          :to="{ name: 'model-editor', params: { id: modelId }, query: editorQuery() }"
        >
          {{ t('models.validationDiagramOpen') }}
        </RouterLink>
      </div>
    </div>
    <ul v-if="expanded" class="validation-diagram-issues__list">
      <li
        v-for="(issue, index) in group.issues"
        :key="`${issue.code}:${issue.instanceId ?? index}`"
        class="validation-diagram-issues__issue"
        :class="levelClass(issue.level)"
      >
        <RouterLink
          v-if="issue.instanceId"
          class="validation-diagram-issues__message"
          :title="issue.code"
          :to="{
            name: 'model-editor',
            params: { id: modelId },
            query: editorQuery(issue.instanceId),
          }"
        >
          {{ issueTitle(issue) }}
        </RouterLink>
        <span v-else class="validation-diagram-issues__message" :title="issue.code">
          {{ issueTitle(issue) }}
        </span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.validation-diagram-issues {
  min-width: 0;
  max-width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.validation-diagram-issues__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
  max-width: 100%;
  padding: 10px 12px;
}

.validation-diagram-issues__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 12px;
  max-width: 100%;
  margin-left: auto;
}

.validation-diagram-issues__toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 12rem;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  color: inherit;
}

.validation-diagram-issues__toggle:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
  border-radius: 6px;
}

.validation-diagram-issues__open {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--primary);
  text-decoration: none;
}

.validation-diagram-issues__open:hover {
  text-decoration: underline;
}

.validation-diagram-issues__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.validation-diagram-issues__count {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--warning);
}

.validation-diagram-issues__count_errors {
  color: var(--danger);
}

.validation-diagram-issues__chevron {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  color: var(--text-subtle);
  transition: transform 0.15s ease;
}

.validation-diagram-issues__chevron._open {
  transform: rotate(180deg);
}

.validation-diagram-issues__list {
  margin: 0;
  padding: 4px 12px 10px 38px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.validation-diagram-issues__issue {
  font-size: 12px;
}

.validation-diagram-issues__message {
  color: var(--text-muted);
  text-decoration: none;
}

.validation-diagram-issues__issue_level_error .validation-diagram-issues__message {
  color: var(--danger);
}

.validation-diagram-issues__issue_level_warning .validation-diagram-issues__message {
  color: var(--warning);
}
</style>
