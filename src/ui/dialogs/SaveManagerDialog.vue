<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useGameDialog } from "@/composables/useGameDialog";
import SaveExportView from "@/pages/SaveExportView.vue";

defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const view = ref<InstanceType<typeof SaveExportView>>();
const closeButton = ref<HTMLButtonElement>();
const { state: confirmation } = useGameDialog();
const opener = document.activeElement;
onMounted(() => closeButton.value?.focus());
onUnmounted(() => {
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
});

function requestClose() {
  if (!view.value?.busy) emit("close");
}
</script>

<template>
  <div
    class="mg-modal-overlay"
    :inert="confirmation.visible || undefined"
    :aria-hidden="confirmation.visible || undefined"
    @click.self="requestClose"
    @keydown.esc.stop="requestClose"
  >
    <div class="mg-modal-card mg-modal-card--wide" role="dialog" aria-modal="true" aria-labelledby="save-manager-title">
      <button ref="closeButton" class="mg-modal__close" type="button" aria-label="关闭" :disabled="view?.busy" @click="requestClose">
        <i class="fas fa-times" aria-hidden="true"></i>
      </button>
      <h2 id="save-manager-title" class="mg-modal__title">{{ title }}</h2>
      <div class="mg-modal__body mg-scroll">
        <SaveExportView ref="view" embedded @close="emit('close')" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.mg-modal__close:disabled { opacity: 0.45; cursor: wait; }
</style>
