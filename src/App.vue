<template>
  <section v-if="persistenceMode === 'failed'" class="storage-notice" role="alert">
    <h1>无法打开本地存档</h1>
    <p>为保护原有进度，未切换到空白游戏。请关闭其他游戏标签页后重试；不要清除浏览器网站数据。</p>
    <button type="button" @click="retry">重新打开</button>
  </section>
  <template v-else>
    <aside v-if="persistenceMode === 'memory'" class="storage-notice" role="alert">
      临时存储模式：当前浏览器无法持久保存进度，刷新或关闭页面会丢失。离开前请在游戏内「存档」→「导出完整备份」保存进度。
    </aside>
    <RouterView />
    <GameDialog />
  </template>
</template>

<script setup lang="ts">
import GameDialog from "@/ui/dialogs/GameDialog.vue";
defineProps<{ persistenceMode?: "opfs" | "memory" | "failed" }>();
function retry() { window.location.reload(); }
</script>

<style scoped>
.storage-notice {
  flex: none;
  padding: 12px 20px;
  color: #291700;
  background: #fff0bd;
  font-size: 16px;
  line-height: 1.5;
}
</style>
