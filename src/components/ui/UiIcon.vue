<script setup lang="ts">
import { computed } from "vue"

/**
 * UI-иконка из public/icons/{name}.svg. Замена шрифта Material Symbols.
 */
const props = defineProps<{
  name: string
  alt?: string
  /** Залить одноцветную иконку currentColor. У <img> CSS color не действует. */
  tint?: boolean
}>()

const src = computed(() => `${import.meta.env.BASE_URL}icons/${props.name}.svg`)
</script>

<template>
  <span
    v-if="tint"
    class="ui-icon ui-icon--tint"
    aria-hidden="true"
    :style="{ '--ui-icon-url': `url('${src}')` }"
  />
  <img
    v-else
    :src="src"
    class="ui-icon"
    :alt="alt ?? ''"
  >
</template>

<style scoped>
.ui-icon {
  display: inline-block;
  width: 24px;
  height: 24px;
  object-fit: contain;
  vertical-align: middle;
  flex-shrink: 0;
  opacity: 0.7;
}

.ui-icon--tint {
  opacity: 1;
  background-color: currentColor;
  -webkit-mask: var(--ui-icon-url) center / contain no-repeat;
  mask: var(--ui-icon-url) center / contain no-repeat;
}
</style>
