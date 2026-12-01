import { z } from "zod";
import { messageSchema } from "@/persistence/fullSaveMessageCodec";
import { validateGameVariablesRoot } from "@/engine/variablePolicy";
import { SESSION_STATES } from "@/types/session";
import { PIPELINE_STATES } from "@/types/pipeline";
import type { FullSaveExportV2 } from "@/persistence/exportSave";

const record = z.record(z.string(), z.unknown());
const variable = z.object({
  rootId: z.string(), version: z.number(), stateHash: z.string(),
  updatedAt: z.string(), root: record,
});
const schema = z.object({
  checkpointSnapshots: z.array(z.object({
    id: z.string(), kind: z.enum(["idle_checkpoint", "combat_checkpoint", "save_checkpoint"]),
    snapshotVersion: z.literal(1), createdAt: z.string(), reason: z.string(),
    sessionSnapshot: z.object({
      sessionState: z.enum(SESSION_STATES), pipelineState: z.enum(PIPELINE_STATES).nullable(),
      activeRequestId: z.string().nullable(),
    }),
    variableValue: variable.nullable(), chatMessages: z.array(messageSchema),
  })),
  saveMeta: z.array(z.object({ id: z.string(), label: z.string(), createdAt: z.string(), updatedAt: z.string(), checkpointId: z.string() })),
  eventLog: z.array(z.object({ id: z.string(), type: z.string(), createdAt: z.string(), source: z.string(), payload: record })),
  chatMessages: z.array(messageSchema),
  variableValue: variable.nullable(),
  variableChangeLog: z.array(z.object({
    id: z.string(), rootId: z.string(), requestId: z.string(), toolCallId: z.string(),
    contextVersion: z.number(), stateHashBefore: z.string(), stateHashAfter: z.string(),
    patches: z.array(z.object({ path: z.string(), value: z.unknown() })), createdAt: z.string(),
  })),
  worldInfo: z.array(z.object({
    id: z.string(), keywords: z.array(z.string()), priority: z.number(), enabled: z.boolean(),
    isConstant: z.boolean(), content: z.string().optional(),
  })),
});

export function validateFullSaveData(data: FullSaveExportV2["data"]): void {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error(`[FULL_SAVE_IMPORT_INVALID] ${result.error.message}`);
  for (const value of [data.variableValue, ...data.checkpointSnapshots.map((entry) => entry.variableValue)]) {
    if (value) validateGameVariablesRoot(value.root);
  }
}
