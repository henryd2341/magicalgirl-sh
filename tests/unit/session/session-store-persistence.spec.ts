import { VariableEngine } from "@/engine/variableEngine";
import {
  DbWorkerClient,
  createInProcessDbWorkerEndpoint,
} from "@/persistence/dbClient";
import { DbRuntimeSnapshotRepository } from "@/persistence/repositories/runtimeSnapshotRepository";
import { DbVariableRepository } from "@/persistence/repositories/variableRepository";
import { useSessionStore } from "@/stores/sessionStore";
import { createDbWorkerRuntime } from "@/workers/db.worker";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it, vi } from "vitest";

describe("sessionStore persistence hydration", () => {
  it("publishes an already committed checkpoint without writing variable or runtime repositories", async () => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    const variables = new VariableEngine().createInitialState();
    variables.root.player.learnedSkills.player = ["10"];
    await new DbVariableRepository(client).saveCurrent(variables);
    setActivePinia(createPinia());
    const session = useSessionStore();
    const variableSave = vi.spyOn(DbVariableRepository.prototype, "saveCurrent");
    const runtimeSave = vi.spyOn(DbRuntimeSnapshotRepository.prototype, "saveCurrent");
    try {
      await session.reloadCommittedCheckpointSnapshot({
        id: "committed", kind: "idle_checkpoint", snapshotVersion: 1, createdAt: "now", reason: "before_ai_request",
        sessionSnapshot: { sessionState: "IDLE", activeRequestId: null, pipelineState: null },
        variableValue: variables, chatMessages: [],
      }, client);
      expect(session.isSkillLearned("player", "10")).toBe(true);
      expect(variableSave).not.toHaveBeenCalled();
      expect(runtimeSave).not.toHaveBeenCalled();
      const read = vi.spyOn(DbVariableRepository.prototype, "getCurrent").mockRejectedValueOnce(new Error("read failed"));
      const version = session.variableVersion;
      try {
        await expect(session.reloadCommittedCheckpointSnapshot({
          id: "committed", kind: "idle_checkpoint", snapshotVersion: 1, createdAt: "now", reason: "before_ai_request",
          sessionSnapshot: { sessionState: "IDLE", activeRequestId: null, pipelineState: null },
          variableValue: variables, chatMessages: [],
        }, client)).rejects.toThrow("read failed");
        expect(session.variableVersion).toBe(version);
      } finally { read.mockRestore(); }

    } finally {
      variableSave.mockRestore();
      runtimeSave.mockRestore();
    }
  });

  it("hydrates learned skills when attaching an existing save database", async () => {
    const client = new DbWorkerClient(
      createInProcessDbWorkerEndpoint(createDbWorkerRuntime()),
    );
    await client.initialize();
    const variables = new VariableEngine().createInitialState();
    variables.root.player.learnedSkills.player = ["10"];
    variables.root.player.equippedSkills = ["10"];
    await new DbVariableRepository(client).saveCurrent(variables);

    setActivePinia(createPinia());
    const sessionStore = useSessionStore();
    await sessionStore.configurePersistence({ client });

    expect(sessionStore.isSkillLearned("player", "10")).toBe(true);
  });
});