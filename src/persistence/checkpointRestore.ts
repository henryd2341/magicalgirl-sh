import type { DbWorkerClient } from "@/persistence/dbClient";
import { createRuntimeSnapshotRecord } from "@/engine/runtimePersistenceService";
import type { CheckpointSnapshotRecord } from "@/types/recovery";
import type { ChatMessage } from "@/types/chat";

export function prepareCheckpointRuntime(checkpoint: CheckpointSnapshotRecord) {
  return createRuntimeSnapshotRecord({
    sessionSnapshot: checkpoint.sessionSnapshot,
    pendingBattle: checkpoint.pendingBattle ?? null,
    activeBattle: checkpoint.activeBattle ?? null,
  });
}

export async function commitCheckpointRestore(
  client: DbWorkerClient,
  checkpoint: CheckpointSnapshotRecord,
  chatMessages: ChatMessage[],
): Promise<void> {
  await client.restoreCheckpoint({
    checkpoint, chatMessages, runtimeSnapshot: prepareCheckpointRuntime(checkpoint),
  });
}
