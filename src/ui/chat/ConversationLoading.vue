<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
const props = defineProps<{ startedAt: number | null }>();
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
watch(
  () => props.startedAt,
  startedAt => {
    clearInterval(timer);
    now.value = Date.now();
    if (startedAt !== null)
      timer = setInterval(() => {
        now.value = Date.now();
      }, 1000);
  },
  { immediate: true },
);
onUnmounted(() => clearInterval(timer));
const elapsed = computed(() => {
  const seconds = Math.max(0, Math.floor((now.value - (props.startedAt ?? now.value)) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
});
</script>
<template>
  <div v-if="startedAt !== null" class="conversation-loading">
    <span class="conversation-loading__star" aria-hidden="true">✦</span>
    <span class="conversation-loading__status" role="status" aria-live="polite">正在生成回复</span>
    <span class="conversation-loading__elapsed" aria-live="off">已用时 {{ elapsed }}</span>
  </div>
</template>
<style scoped>
.conversation-loading {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px 10px;
  margin-block: 8px;
  padding: 10px 12px;
  border: 1px solid var(--mg-border-light);
  border-radius: var(--mg-radius);
  background: var(--mg-accent-subtle);
  color: var(--mg-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
.conversation-loading__star {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  color: var(--mg-accent);
  font-size: 26px;
  animation: conversation-star-breathe 2.8s ease-in-out infinite;
}
.conversation-loading__status {
  color: var(--mg-text);
  font-weight: 600;
}
.conversation-loading__elapsed {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
@keyframes conversation-star-breathe {
  0%, 100% { opacity: 0.5; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1); }
}
@media (max-width: 480px) {
  .conversation-loading {
    grid-template-columns: auto minmax(0, 1fr);
    row-gap: 0;
  }
  .conversation-loading__star {
    grid-row: span 2;
  }
  .conversation-loading__elapsed {
    grid-column: 2;
  }
}
@media (prefers-reduced-motion: reduce) {
  .conversation-loading__star {
    animation: none;
  }
}
</style>
