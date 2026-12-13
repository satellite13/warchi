<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import MainPanelLayout from '@/components/layout/MainPanelLayout.vue'

const { t } = useI18n()
const layoutRef = ref<{ setRightCollapsed: (value: boolean) => void } | null>(null)

function setRightCollapsed(value: boolean): void {
  layoutRef.value?.setRightCollapsed(value)
}

defineExpose({ setRightCollapsed })
</script>

<template>
  <MainPanelLayout
    ref="layoutRef"
    storage-key="warchi:model-editor:workspace"
    :default-left-width="320"
    :default-right-width="360"
    :left-resizer-title="t('models.resizeLeftPanelWidth')"
    :right-resizer-title="t('models.resizeRightPanelWidth')"
    :collapse-left-title="t('models.hideLeftPanel')"
    :expand-left-title="t('models.showLeftPanel')"
    :collapse-right-title="t('models.hideRightPanel')"
    :expand-right-title="t('models.showRightPanel')"
  >
    <template #left>
      <slot name="left" />
    </template>
    <template #default>
      <slot />
    </template>
    <template #right>
      <slot name="right" />
    </template>
  </MainPanelLayout>
</template>
