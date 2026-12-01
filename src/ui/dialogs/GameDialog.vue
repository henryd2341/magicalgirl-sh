<script setup lang="ts">
import { useGameDialog } from "@/composables/useGameDialog";
import { ref, watch } from "vue";

const { state, handleConfirm, handleCancel } = useGameDialog();

const dialog = ref<HTMLElement>();
function keepFocus(event: KeyboardEvent) {
  const buttons = dialog.value!.querySelectorAll("button");
  const first = buttons[0], last = buttons[buttons.length - 1];
  if (document.activeElement !== (event.shiftKey ? first : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}
watch(() => state.visible, (visible, _, onCleanup) => {
  if (!visible) return;
  const previousFocus = document.activeElement;
  dialog.value?.querySelector("button")?.focus();
  onCleanup(() => {
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  });
}, { flush: "post" });
</script>

<template>
  <div
    v-if="state.visible"
    class="mg-modal-overlay"
    @click.self="handleCancel"
  >
    <div ref="dialog" class="mg-modal-card game-dialog" role="dialog" aria-modal="true" aria-labelledby="game-dialog-title" @keydown.esc.stop.prevent="handleCancel" @keydown.tab="keepFocus">
      <h2 id="game-dialog-title" class="mg-modal__title">
        <i :class="state.type === 'alert' ? 'fas fa-info-circle' : 'fas fa-question-circle'"></i>
        {{ state.type === "alert" ? "提示" : "确认" }}
      </h2>
      <div class="mg-modal__body game-dialog__body">
        <p class="game-dialog__message">{{ state.message }}</p>
      </div>
      <div class="game-dialog__actions">
        <button
          v-if="state.type === 'confirm'"
          class="mg-btn mg-btn--ghost"
          @click.stop="handleCancel"
        >
          {{ state.cancelText }}
        </button>
        <button
          class="mg-btn mg-btn--primary"
          @click.stop="handleConfirm"
        >
          {{ state.confirmText }}
        </button>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.game-dialog {
  max-width: 420px;
}

.game-dialog__body {
  text-align: center;
}

.game-dialog__message {
  margin: 0;
  font-size: var(--mg-font-base);
  line-height: var(--mg-leading-relaxed);
  color: var(--mg-text);
  white-space: pre-wrap;
}

.game-dialog__actions {
  display: flex;
  justify-content: center;
  gap: 12px;
  padding: 0 var(--mg-space-lg) var(--mg-space-lg);
}
</style>
