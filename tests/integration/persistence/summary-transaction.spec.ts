import { expect, it, vi } from "vitest";
import { createDbWorkerRuntime } from "@/workers/db.worker";
import { DbWorkerClient } from "@/persistence/dbClient";
import { DbChatHistoryRepository, InMemoryChatHistoryRepository } from "@/persistence/repositories/chatHistoryRepository";
import type { ChatMessage } from "@/types/chat";
import type { SqliteDatabase } from "@/persistence/sqlite/sqliteWasm";

const source: ChatMessage = {
  id: "source", role: "assistant", kind: "normal", content: "original",
  user_visible: true, ai_visible: true, provisional: false, finalized: true,
  failed: false, created_at: "2026-12-01",
};
const summary: ChatMessage = { ...source, id: "summary", kind: "context_summary", content: "summary" };

it("rolls back both summary insertion and source visibility when writing the source fails", async () => {
  const runtime = createDbWorkerRuntime({ storage: "memory" });
  const client = new DbWorkerClient(runtime);
  await client.initialize();
  const repository = new DbChatHistoryRepository(client);
  await repository.save(source);
  const db = (runtime.getState() as unknown as { sqliteDatabase: SqliteDatabase }).sqliteDatabase;
  const exec = db.exec.bind(db);
  const spy = vi.spyOn(db, "exec").mockImplementation(async (sql, bind) => {
    if (sql.includes("INSERT INTO chat_history") && bind?.[0] === source.id) throw new Error("SQLITE_FULL");
    return exec(sql, bind);
  });
  await expect(repository.commitSummary(summary, [source.id])).rejects.toThrow("SQLITE_FULL");
  expect(await repository.list()).toEqual([source]);
  spy.mockRestore();
  await repository.commitSummary(summary, [source.id]);
  expect(await repository.getById(source.id)).toMatchObject({ ai_visible: false });
  expect(await repository.getById(summary.id)).toEqual(summary);
});

it("does not publish an in-memory summary if a source is missing", async () => {
  const repository = new InMemoryChatHistoryRepository();
  await repository.save(source);
  await expect(repository.commitSummary(summary, [source.id, "missing"])).rejects.toThrow("Invalid summary source");
  expect(await repository.list()).toEqual([source]);
  await repository.commitSummary(summary, [source.id]);
  expect(await repository.getById(source.id)).toMatchObject({ ai_visible: false });
});
