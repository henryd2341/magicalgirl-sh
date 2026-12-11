<script setup lang="ts">
import { useSessionStore } from "@/stores/sessionStore";
import { ref } from "vue";

const sessionStore = useSessionStore();
const requestError = ref("");

async function continueStory(): Promise<void> {
  requestError.value = "";
  try {
    await sessionStore.continuePostCombatStory();
  } catch (error) {
    requestError.value = error instanceof Error ? error.message : "续写失败，请检查网络或 API 设置后重试。";
  }
}
</script>

<template>
  <section
    id="post-combat-panel"
    class="post-combat-panel scrapbook-panel"
    aria-label="战后续写"
  >
    <p v-if="requestError" role="alert">{{ requestError }}</p>
    <button type="button" class="primary-cta" :disabled="sessionStore.isStoryTurnRunning" @click="continueStory">
      继续剧情
    </button>
  </section>
</template>
