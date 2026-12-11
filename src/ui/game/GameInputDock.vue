<script setup lang="ts">
import { computed, ref } from "vue";
import { storeToRefs } from "pinia";
import { useSessionStore } from "@/stores/sessionStore";
import ChatInputBox from "@/ui/chat/ChatInputBox.vue";

const sessionStore = useSessionStore();
const { snapshot } = storeToRefs(sessionStore);
const requestError = ref("");

const inputDisabled = computed(() => {
  if (sessionStore.isStoryTurnRunning) return true;
  const state = snapshot.value.sessionState;
  return state !== "IDLE";
});

async function submitMessage(content: string, accept: () => void): Promise<void> {
  requestError.value = "";
  try {
    await sessionStore.runStoryTurn(content, accept);
  } catch (error) {
    requestError.value = error instanceof Error ? error.message : "发送失败，请检查网络或 API 设置后重试。";
  }
}
</script>

<template>
  <section id="game-input-dock" class="game-input-dock">
    <p v-if="requestError" role="alert">{{ requestError }}</p>
    <ChatInputBox
      :disabled="inputDisabled"
      @submit-message="submitMessage"
    />
  </section>
</template>
