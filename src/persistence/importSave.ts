import { prepareCheckpointRuntime } from "@/persistence/checkpointRestore";
import { validateFullSaveData } from "@/persistence/fullSaveValidation";
import { syncRawWorldInfoEntries } from "@/content/rawWorldInfoLoader";
import { syncPlayerGenderWorldInfoActivation } from "@/content/worldInfoActivation";
import type { DbWorkerClient } from "@/persistence/dbClient";
import {
  FULL_SAVE_EXPORT_FORMAT,
  type NormalizedFullSavePayload,
} from "@/persistence/exportSave";
import { decodeFullSaveV3Data } from "@/persistence/fullSaveMessageCodec";
import { InMemoryVariableRepository } from "@/persistence/repositories/variableRepository";
import { InMemoryWorldInfoRepository } from "@/persistence/repositories/worldInfoRepository";
import type { SaveSlotRecord } from "@/persistence/saveSlotTypes";
import type { CheckpointSnapshotRecord } from "@/types/recovery";

export interface FullSaveImportIdFactory {
  slotId: () => string;
}

export interface ImportFullSaveToSlotInput {
  client: DbWorkerClient;
  jsonText: string;
  sourceFileName: string;
  idFactory?: FullSaveImportIdFactory;
  now?: () => string;
}

export interface ImportFullSaveToSlotResult {
  ok: true;
  slotId: string;
  createdCheckpointId: string;
}

export interface RestoreFullSaveSlotInput {
  client: DbWorkerClient;
  slotId: string;
}

export interface RestoreFullSaveSlotResult {
  ok: true;
  slotId: string;
  checkpoint: CheckpointSnapshotRecord;
}

function defaultSlotId(): string {
  return `save-slot-${Date.now().toString(36)}-${Math.random()
    .toString(16)
    .slice(2, 10)}`;
}

function invalidImport(message: string): Error {
  return new Error(`[FULL_SAVE_IMPORT_INVALID] ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertArray(value: unknown, fieldName: string): asserts value is unknown[] {
  if (!Array.isArray(value)) {
    throw invalidImport(`Missing or invalid data.${fieldName}.`);
  }
}

function normalizeLegacyWorldInfo(payload: NormalizedFullSavePayload): void {
  if (payload.version !== 1 || !Array.isArray(payload.data.worldInfo)) return;
  // V1 predates isConstant; the original SQL writer stored an absent flag as 0.
  payload.data.worldInfo = payload.data.worldInfo.map((entry) =>
    isRecord(entry) && !Object.hasOwn(entry, "isConstant") ? { ...entry, isConstant: false } : entry,
  );
}

export function parseFullSaveImport(jsonText: string): NormalizedFullSavePayload {
  let parsed: unknown;

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw invalidImport("JSON parse failed.");
  }

  if (!isRecord(parsed)) {
    throw invalidImport("Payload must be an object.");
  }

  if (parsed.format !== FULL_SAVE_EXPORT_FORMAT) {
    throw invalidImport("Unsupported save export format.");
  }

  const version = parsed.version;
  if (version !== 1 && version !== 2 && version !== 3) {
    throw invalidImport("Unsupported save export version. Expected 1, 2 or 3.");
  }

  if (
    typeof parsed.exportedAt !== "string" ||
    typeof parsed.exportId !== "string" ||
    typeof parsed.createdCheckpointId !== "string" ||
    typeof parsed.saveMetaId !== "string" ||
    !isRecord(parsed.data)
  ) {
    throw invalidImport("Missing required save export metadata.");
  }

  assertArray(parsed.data.checkpointSnapshots, "checkpointSnapshots");
  assertArray(parsed.data.saveMeta, "saveMeta");
  assertArray(parsed.data.eventLog, "eventLog");
  if (version !== 3) assertArray(parsed.data.chatMessages, "chatMessages");
  assertArray(parsed.data.variableChangeLog, "variableChangeLog");
  assertArray(parsed.data.worldInfo, "worldInfo");

  const payload = (version === 3
    ? { ...parsed, version: 2, data: decodeFullSaveV3Data(parsed.data) }
    : parsed) as unknown as NormalizedFullSavePayload;
  normalizeLegacyWorldInfo(payload);
  validateFullSaveData(payload.data);
  const createdCheckpoint = payload.data.checkpointSnapshots.find(
    (checkpoint) => isRecord(checkpoint) && checkpoint.id === payload.createdCheckpointId,
  );
  if (!createdCheckpoint || createdCheckpoint.kind !== "save_checkpoint") {
    throw invalidImport("createdCheckpointId must point to a save checkpoint.");
  }
  return payload;
}

function createSlotLabel(payload: NormalizedFullSavePayload): string {
  const saveMeta = payload.data.saveMeta.find(
    (record) => record.id === payload.saveMetaId,
  );

  return saveMeta?.label ?? `导入存档 ${payload.exportedAt}`;
}

export async function importFullSaveToSlot(
  input: ImportFullSaveToSlotInput,
): Promise<ImportFullSaveToSlotResult> {
  const payload = parseFullSaveImport(input.jsonText);
  const slot: SaveSlotRecord = {
    id: input.idFactory?.slotId() ?? defaultSlotId(),
    sourceFileName: input.sourceFileName,
    importedAt: input.now?.() ?? new Date().toISOString(),
    exportedAt: payload.exportedAt,
    exportId: payload.exportId,
    createdCheckpointId: payload.createdCheckpointId,
    saveMetaId: payload.saveMetaId,
    label: createSlotLabel(payload),
    payload,
  };

  await input.client.saveSaveSlot(slot);

  return {
    ok: true,
    slotId: slot.id,
    createdCheckpointId: slot.createdCheckpointId,
  };
}

export async function restoreFullSaveSlot(
  input: RestoreFullSaveSlotInput,
): Promise<RestoreFullSaveSlotResult> {
  const slot = await input.client.getSaveSlotById(input.slotId);

  if (!slot) {
    throw new Error(`[SAVE_SLOT_NOT_FOUND] No save slot found: ${input.slotId}.`);
  }

  normalizeLegacyWorldInfo(slot.payload);
  validateFullSaveData(slot.payload.data);
  const checkpoint = slot.payload.data.checkpointSnapshots.find(
    (candidate) => candidate.id === slot.createdCheckpointId,
  );

  if (!checkpoint) {
    throw invalidImport("Save slot is missing its created checkpoint.");
  }

  const worldInfoRepository = new InMemoryWorldInfoRepository();
  for (const entry of slot.payload.data.worldInfo) {
    await worldInfoRepository.save({ ...entry, content: "content" in entry ? entry.content ?? "" : "" });
  }
  await syncRawWorldInfoEntries(worldInfoRepository);
  const variableRepository = new InMemoryVariableRepository();
  const variableValue = checkpoint.variableValue ?? slot.payload.data.variableValue;
  if (variableValue) await variableRepository.saveCurrent(variableValue);
  await syncPlayerGenderWorldInfoActivation({ variableRepository, worldInfoRepository });
  const runtimeSnapshot = prepareCheckpointRuntime(checkpoint);
  await input.client.replaceFullSaveData({
    ...slot.payload.data, variableValue, worldInfo: await worldInfoRepository.list(),
  }, runtimeSnapshot);

  return {
    ok: true,
    slotId: slot.id,
    checkpoint,
  };
}
