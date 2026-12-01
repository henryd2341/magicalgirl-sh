/* eslint-disable no-unused-vars */

import {
  createBrowserDbWorkerEndpoint,
  type BrowserDbWorkerLike,
} from "@/persistence/dbClient";
import type { CheckpointSnapshotRecord } from "@/types/recovery";
import { reactive } from "vue";
import { describe, expect, it } from "vitest";

class StructuredCloneWorker implements BrowserDbWorkerLike {
  private listener: ((event: { data: unknown }) => void) | null = null;

  public postedMessage: unknown = null;

  public postMessage(message: unknown): void {
    this.postedMessage = structuredClone(message);
    const id = (this.postedMessage as { id: string }).id;
    queueMicrotask(() => {
      this.listener?.({
        data: {
          id,
          response: {
            type: "save_checkpoint_snapshot_result",
            payload: {
              savedId: "checkpoint-reactive",
            },
          },
        },
      });
    });
  }

  public addEventListener(
    type: "message" | "error" | "messageerror",
    listener: (event: { data: unknown }) => void,
  ): void {
    if (type === "message") {
      this.listener = listener;
    }
  }

  public removeEventListener(): void {
    this.listener = null;
  }
}

describe("createBrowserDbWorkerEndpoint", () => {
  it("strips Vue proxies before posting requests to a real Worker boundary", async () => {
    const worker = new StructuredCloneWorker();
    const endpoint = createBrowserDbWorkerEndpoint(worker);
    const checkpoint = reactive<CheckpointSnapshotRecord>({
      id: "checkpoint-reactive",
      kind: "save_checkpoint",
      snapshotVersion: 1,
      createdAt: "2026-05-25T12:00:00.000Z",
      reason: "manual_save_export",
      sessionSnapshot: {
        sessionState: "IDLE",
        pipelineState: null,
        activeRequestId: null,
      },
      variableValue: null,
      chatMessages: [],
    });

    await expect(
      endpoint.post({
        type: "save_checkpoint_snapshot",
        payload: checkpoint,
      }),
    ).resolves.toEqual({
      type: "save_checkpoint_snapshot_result",
      payload: {
        savedId: "checkpoint-reactive",
      },
    });
    expect(worker.postedMessage).toMatchObject({
      request: {
        payload: {
          id: "checkpoint-reactive",
        },
      },
    });
  });
});


it("rejects all pending requests on worker failure and removes their listeners", async () => {
  const listeners = new Map<string, Set<(event: { data: unknown }) => void>>();
  const worker: BrowserDbWorkerLike = {
    postMessage() {},
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
  };
  const endpoint = createBrowserDbWorkerEndpoint(worker);
  const first = expect(endpoint.post({ type: "initialize" })).rejects.toThrow("Worker");
  const second = expect(endpoint.post({ type: "list_chat_messages" })).rejects.toThrow("Worker");
  for (const listener of [...listeners.get("error")!]) listener({ data: null });
  await Promise.all([first, second]);
  expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
});

it("rejects when posting fails", async () => {
  const worker = new StructuredCloneWorker();
  worker.postMessage = () => { throw new Error("clone failed"); };
  await expect(createBrowserDbWorkerEndpoint(worker).post({ type: "initialize" })).rejects.toThrow("clone failed");
});


it.each(["error", "messageerror"] as const)("rejects requests after an idle %s without posting to the dead worker", async (eventType) => {
  const listeners = new Map<string, (event: { data: unknown }) => void>();
  let posts = 0;
  const worker: BrowserDbWorkerLike = {
    postMessage() { posts++; },
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const endpoint = createBrowserDbWorkerEndpoint(worker);
  listeners.get(eventType)!({ data: null });
  await expect(endpoint.post({ type: "initialize" })).rejects.toThrow("当前无法保存或导出");
  expect(posts).toBe(0);
});
