/* eslint-disable no-unused-vars */
import { expect, it, vi } from "vitest";

it("replies with the request id when a worker database operation throws", async () => {
  const originalDocument = globalThis.document;
  const replies = vi.fn();
  let onMessage: ((event: { data: unknown }) => Promise<void>) | undefined;
  vi.resetModules();
  vi.stubGlobal("document", undefined);
  vi.stubGlobal("postMessage", replies);
  vi.stubGlobal("addEventListener", (_type: string, callback: typeof onMessage) => { onMessage = callback; });
  try {
    await import("@/workers/db.worker");
    vi.stubGlobal("document", originalDocument);
    expect(onMessage).toBeTypeOf("function");
    await onMessage!({ data: { id: "init", request: { type: "initialize" } } });
    await onMessage!({ data: { id: "failed-write", request: { type: "save_chat_message", payload: null } } });
    expect(replies).toHaveBeenLastCalledWith({
      id: "failed-write",
      response: { type: "error", payload: { code: "DB_WORKER_OPERATION_FAILED", message: expect.any(String) } },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
