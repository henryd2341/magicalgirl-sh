<script setup lang="ts">
/* eslint-disable no-undef */
import { getChatPersistenceClient } from "@/persistence/chatRuntime";
import { createFullSaveExport } from "@/persistence/exportSave";
import {
  importFullSaveToSlot,
  restoreFullSaveSlot,
} from "@/persistence/importSave";
import { DbChatHistoryRepository } from "@/persistence/repositories/chatHistoryRepository";
import { DbCheckpointRepository } from "@/persistence/repositories/checkpointRepository";
import { DbEventLogRepository } from "@/persistence/repositories/eventLogRepository";
import { DbSaveMetaRepository } from "@/persistence/repositories/saveMetaRepository";
import {
  DbVariableChangeLogRepository,
  DbVariableRepository,
} from "@/persistence/repositories/variableRepository";
import { DbWorldInfoRepository } from "@/persistence/repositories/worldInfoRepository";
import type { SaveSlotRecord } from "@/persistence/saveSlotTypes";
import { useBattleStore } from "@/stores/battleStore";
import { useChatStore } from "@/stores/chatStore";
import { useSessionStore } from "@/stores/sessionStore";
import { useGameDialog } from "@/composables/useGameDialog";
import { computed, nextTick, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

defineProps<{ embedded?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const router = useRouter();
const sessionStore = useSessionStore();
const battleStore = useBattleStore();
const chatStore = useChatStore();
const { confirm } = useGameDialog();
const persistenceClient = getChatPersistenceClient();
const action = ref<"export" | "import" | "rename" | "delete" | "confirm-load" | "load" | null>(null);
const busy = computed(() => action.value !== null);
defineExpose({ busy });
const loadTarget = ref("");
const listingSlots = ref(true);
const isDeletingSlotId = ref<string | null>(null);
const selectedImportFile = ref<File | null>(null);
const saveSlots = ref<SaveSlotRecord[]>([]);
const lastExport = ref<{
  fileName: string;
  checkpointId: string;
  exportedAt: string;
} | null>(null);
const lastImport = ref<{
  sourceFileName: string;
  checkpointId: string;
} | null>(null);
const lastRestore = ref<{
  slotId: string;
  checkpointId: string;
} | null>(null);
const lastDelete = ref<{
  slotId: string;
} | null>(null);
const errorMessage = ref<string | null>(null);

onMounted(async () => {
  try {
    await refreshSaveSlots();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "存档列表读取失败。";
  } finally {
    listingSlots.value = false;
  }
});

function returnToGame() {
  if (!busy.value) emit("close");
}

function createDownload(fileName: string, jsonText: string) {
  const blob = new window.Blob([jsonText], {
    type: "application/json;charset=utf-8",
  });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.URL.revokeObjectURL(url);
}

async function refreshSaveSlots() {
  if (!persistenceClient) {
    saveSlots.value = [];
    return;
  }

  saveSlots.value = await persistenceClient.listSaveSlots();
}

function onImportFileChanged(event: Event) {
  const input = event.target as HTMLInputElement;
  selectedImportFile.value = input.files?.[0] ?? null;
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      resolve(String(reader.result ?? ""));
    });
    reader.addEventListener("error", () => {
      reject(reader.error ?? new Error("读取导入文件失败。"));
    });
    reader.readAsText(file);
  });
}

async function exportFullSave() {
  if (!persistenceClient || action.value) {
    return;
  }

  action.value = "export";
  errorMessage.value = null;

  try {
    const result = await createFullSaveExport({
      repositories: {
        checkpointRepository: new DbCheckpointRepository(persistenceClient),
        eventLogRepository: new DbEventLogRepository(persistenceClient),
        saveMetaRepository: new DbSaveMetaRepository(persistenceClient),
        chatRepository: new DbChatHistoryRepository(persistenceClient),
        variableRepository: new DbVariableRepository(persistenceClient),
        variableChangeLogRepository: new DbVariableChangeLogRepository(
          persistenceClient,
        ),
        worldInfoRepository: new DbWorldInfoRepository(persistenceClient),
      },
      getSessionSnapshot: () => sessionStore.snapshot,
      getPendingBattle: () => battleStore.pendingBattle,
      getActiveBattle: () => battleStore.activeBattle,
    });

    createDownload(result.fileName, result.jsonText);
    lastExport.value = {
      fileName: result.fileName,
      checkpointId: result.exportRecord.checkpointId,
      exportedAt: result.exportRecord.updatedAt,
    };
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "完整备份导出失败。";
  } finally {
    action.value = null;
  }
}

async function importSelectedFullSave() {
  if (!persistenceClient || !selectedImportFile.value || action.value) {
    return;
  }

  action.value = "import";
  errorMessage.value = null;
  lastImport.value = null;

  try {
    const file = selectedImportFile.value;
    const result = await importFullSaveToSlot({
      client: persistenceClient,
      jsonText: await readFileText(file),
      sourceFileName: file.name,
    });

    lastImport.value = {
      sourceFileName: file.name,
      checkpointId: result.createdCheckpointId,
    };
    await refreshSaveSlots();
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "完整备份导入失败。";
  } finally {
    action.value = null;
  }
}

async function loadSave(slot?: SaveSlotRecord) {
  if (!persistenceClient || action.value || sessionStore.isStoryTurnRunning) return;

  const trigger = document.activeElement;
  action.value = "confirm-load";
  let committed = false;
  try {
    const prompt = slot
      ? `恢复槽位 ${slot.label} 会覆盖当前游戏进度。是否继续？`
      : "加载最近快照会覆盖当前游戏进度。\n\n提示：建议定期导出完整备份以确保数据安全。\n\n是否继续？";
    if (!(await confirm(prompt))) return;

    loadTarget.value = slot ? `槽位「${slot.label}」` : "最近快照";
    action.value = "load";
    errorMessage.value = null;
    lastRestore.value = null;
    const restoredSlot = slot
      ? await restoreFullSaveSlot({ client: persistenceClient, slotId: slot.id })
      : null;
    if (!restoredSlot) await sessionStore.rollbackToLatestIdleCheckpoint();
    committed = true;
    await chatStore.configurePersistence({ client: persistenceClient });
    await chatStore.refreshMessages({ replaceHistory: true });
    if (restoredSlot) {
      const { slotId, checkpoint } = restoredSlot;
      await sessionStore.reloadCommittedCheckpointSnapshot(checkpoint, persistenceClient);
      lastRestore.value = { slotId, checkpointId: checkpoint.id };
    }
    if (router.currentRoute.value.name !== "game" && await router.push({ name: "game" })) {
      throw new Error("无法进入主游戏。");
    }
    emit("close");
  } catch (error) {
    errorMessage.value = committed ? "存档已恢复，但界面刷新失败。请刷新页面读取已保存的进度。" :
      error instanceof Error ? error.message : "载入存档失败。";
  } finally {
    action.value = null;
    await nextTick();
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
  }
}

const isRenamingSlotId = ref<string | null>(null);
const renameInputValue = ref("");

function startRenameSlot(slot: SaveSlotRecord) {
  isRenamingSlotId.value = slot.id;
  renameInputValue.value = slot.label;
}

function cancelRenameSlot() {
  isRenamingSlotId.value = null;
  renameInputValue.value = "";
}

async function confirmRenameSlot(slot: SaveSlotRecord) {
  if (!persistenceClient || action.value || !renameInputValue.value.trim()) {
    return;
  }

  action.value = "rename";
  try {
    await persistenceClient.renameSaveSlot({
      id: slot.id,
      label: renameInputValue.value.trim(),
    });
    await refreshSaveSlots();
  } finally {
    action.value = null;
    isRenamingSlotId.value = null;
    renameInputValue.value = "";
  }
}

async function deleteSlot(slot: SaveSlotRecord) {
  if (!persistenceClient || action.value) return;
  action.value = "delete";
  try {
    if (!(await confirm(`删除槽位 ${slot.label}。是否继续？`))) return;
    isDeletingSlotId.value = slot.id;
    errorMessage.value = null;
    lastDelete.value = null;
    await persistenceClient.deleteSaveSlot(slot.id);
    await refreshSaveSlots();
    lastDelete.value = {
      slotId: slot.id,
    };
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "删除槽位失败。";
  } finally {
    isDeletingSlotId.value = null;
    action.value = null;
  }
}

function exportSlot(slot: SaveSlotRecord) {
  const safeFileName =
    slot.sourceFileName.trim().length > 0
      ? slot.sourceFileName
      : `magicalgirl-sh-slot-${slot.id}.json`;
  createDownload(safeFileName, JSON.stringify(slot.payload, null, 2));
}
</script>

<template>
  <main
    id="save-export-view"
    :class="action !== 'load' && 'save-export-view scrapbook-panel'"
    role="main"
  >
    <div v-if="action === 'load'" class="save-export-view__restoring" role="status">
      <i class="fas fa-spinner fa-spin" aria-hidden="true"></i>
      <span>正在载入{{ loadTarget }}…</span>
    </div>
    <fieldset v-show="action !== 'load'" class="save-export-view__panel" :disabled="busy">
      <p class="eyebrow eyebrow--lime">Save Manager</p>
      <h1 class="section-heading--playful">存档管理</h1>
      <p class="hero-subtitle">
        创建当前时刻的 save checkpoint，或导入完整恢复数据包到槽位。
      </p>
      <p v-if="!persistenceClient" class="hero-subtitle">
        当前没有可导出的数据库会话。
      </p>
      <p v-if="lastExport" class="hero-subtitle" role="status">
        已导出 {{ lastExport.fileName }}，checkpoint
        {{ lastExport.checkpointId }}，时间 {{ lastExport.exportedAt }}。
      </p>
      <p v-if="lastImport" class="hero-subtitle" role="status">
        已导入槽位 {{ lastImport.sourceFileName }}，checkpoint
        {{ lastImport.checkpointId }}。
      </p>
      <p v-if="lastRestore" class="hero-subtitle" role="status">
        已从槽位 {{ lastRestore.slotId }} 恢复到
        {{ lastRestore.checkpointId }}。
      </p>
      <p v-if="lastDelete" class="hero-subtitle" role="status">
        已删除槽位 {{ lastDelete.slotId }}。
      </p>
      <p v-if="errorMessage" class="hero-subtitle" role="alert">
        {{ errorMessage }}
      </p>
      <p v-if="sessionStore.isStoryTurnRunning" class="hero-subtitle">本轮剧情结束后即可载入存档。</p>
      <div class="save-export-view__actions">
        <button
          id="save-export-full-backup"
          class="primary-cta"
          type="button"
          :disabled="!persistenceClient"
          @click="exportFullSave"
        >
          {{ action === 'export' ? "导出中" : "导出完整备份" }}
        </button>
        <button
          id="save-load-latest-snapshot"
          class="secondary-cta"
          type="button"
          :disabled="!persistenceClient || sessionStore.isStoryTurnRunning"
          @click="loadSave()"
        >
          加载最近快照
        </button>
        <p v-if="persistenceClient" class="hero-subtitle" style="opacity: 0.65; font-size: 0.8rem; margin-top: 2px;">
          提示：此功能加载最近自动保存的快照，建议定期导出完整备份
        </p>
        <label class="secondary-cta" for="save-import-file">
          选择导入文件
        </label>
        <input
          id="save-import-file"
          aria-label="导入完整备份 JSON"
          type="file"
          accept="application/json,.json"
          :disabled="!persistenceClient"
          @change="onImportFileChanged"
        />
        <button
          id="save-import-full-backup"
          class="secondary-cta"
          type="button"
          :disabled="!persistenceClient || !selectedImportFile"
          @click="importSelectedFullSave"
        >
          {{ action === 'import' ? "导入中" : "导入到槽位" }}
        </button>
        <button
          id="save-export-return-game"
          class="secondary-cta"
          type="button"
          @click="returnToGame"
        >
          返回主游戏
        </button>
      </div>

      <section class="save-export-view__slots" aria-label="存档槽位">
        <h2 class="section-heading--playful">存档槽位</h2>
        <p v-if="listingSlots" class="hero-subtitle" role="status">正在读取存档列表…</p>
        <p v-else-if="saveSlots.length === 0 && !errorMessage" class="hero-subtitle">
          暂无导入槽位。
        </p>
        <article
          v-for="slot in saveSlots"
          :key="slot.id"
          class="save-export-view__slot"
        >
          <h3 class="hero-subtitle">
            <template v-if="isRenamingSlotId === slot.id">
              <input
                v-model="renameInputValue"
                class="primary-cta"
                style="width: 300px"
                @keyup.enter="confirmRenameSlot(slot)"
              />
              <button
                type="button"
                class="secondary-cta"
                @click="confirmRenameSlot(slot)"
              >
                确认
              </button>
              <button
                type="button"
                class="secondary-cta secondary-cta--warning"
                @click="cancelRenameSlot"
              >
                取消
              </button>
            </template>
            <template v-else>
              {{ slot.label }}
              <button
                type="button"
                class="secondary-cta"
                @click="startRenameSlot(slot)"
              >
                重命名
              </button>
            </template>
          </h3>
          <p>{{ slot.sourceFileName }}</p>
          <p>{{ slot.createdCheckpointId }}</p>
          <div class="save-export-view__actions">
            <button
              type="button"
              class="secondary-cta secondary-cta--warning"
              :disabled="sessionStore.isStoryTurnRunning"
              @click="loadSave(slot)"
            >
              恢复此槽位
            </button>
            <button
              type="button"
              class="secondary-cta"
              :disabled="isDeletingSlotId === slot.id"
              @click="exportSlot(slot)"
            >
              导出槽位 JSON
            </button>
            <button
              type="button"
              class="secondary-cta secondary-cta--warning"
              @click="deleteSlot(slot)"
            >
              {{ isDeletingSlotId === slot.id ? "删除中" : "删除槽位" }}
            </button>
          </div>
        </article>
      </section>
    </fieldset>
  </main>
</template>

<style lang="scss" scoped>
.save-export-view__panel { border: 0; margin: 0; padding: 0; min-width: 0; }
.save-export-view__restoring {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px 12px;
  border-inline-start: 3px solid var(--mg-accent);
  border-radius: var(--mg-radius-sm);
  background: var(--mg-surface-pink);
  color: var(--mg-text);
  font-family: var(--mg-font-heading);
  font-size: 0.95rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.save-export-view__restoring i { color: var(--mg-accent); }
@media (prefers-reduced-motion: reduce) {
  .save-export-view__restoring i { animation: none; }
}
</style>
