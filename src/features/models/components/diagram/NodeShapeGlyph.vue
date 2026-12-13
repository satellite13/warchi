<script setup lang="ts">
defineProps<{
  shape: string
}>()
</script>

<template>
  <svg width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
    <polygon
      v-if="shape === 'diamond'"
      points="14,1 27,10 14,19 1,10"
      stroke="currentColor"
      stroke-width="1.2"
      fill="none"
    />
    <circle
      v-else-if="shape === 'circle'"
      cx="14"
      cy="10"
      r="8"
      stroke="currentColor"
      stroke-width="1.2"
      fill="none"
    />
    <rect
      v-else
      x="2"
      y="3"
      width="24"
      height="14"
      rx="1"
      stroke="currentColor"
      stroke-width="1.2"
      fill="none"
    />
  </svg>
</template>
