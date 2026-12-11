import "../../helpers/conversationDom";
import type {
  BuiltProviderRequest,
} from "@/orchestrator/harnessContextTypes";
import type {
  ProviderClient,
  ProviderStreamCallbacks,
  ProviderStreamResult,
} from "@/orchestrator/providerClient";
import {
  configureChatPersistenceClient,
  resetChatPersistenceClient,
} from "@/persistence/chatRuntime";
import {
  DbWorkerClient,
  createInProcessDbWorkerEndpoint,
} from "@/persistence/dbClient";
import { router } from "@/router";
import { createDbWorkerRuntime } from "@/workers/db.worker";
import { DbRuntimeSnapshotRepository } from "@/persistence/repositories/runtimeSnapshotRepository";
import { getProviderSettingsRepository } from "@/orchestrator/providerSettings";
import { fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const providerMocks = vi.hoisted(() => ({
  deferred: null as null | {
    resolve: () => void;
    promise: Promise<void>;
  },
}));

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((settled) => {
    resolve = settled;
  });
  return { resolve, promise };
}

class DeferredProviderClient implements ProviderClient {
  public async stream(
    _request: BuiltProviderRequest,
    callbacks: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    await providerMocks.deferred?.promise;
    await callbacks.onTextChunk("收到讯号，叙事继续。");

    return {
      finishReason: "stop",
      toolResults: [],
    };
  }
}

vi.mock("@/orchestrator/providerSettings", async importOriginal => ({
  ...await importOriginal<typeof import("@/orchestrator/providerSettings")>(),
  createConfiguredProviderClient: vi.fn(async () => ({
    client: new DeferredProviderClient(),
    providerInfo: {
      mode: "fake",
      providerName: "deferred-test",
      hasApiKey: false,
    },
  })),
}));

describe("MainGameView provider progress feedback", () => {
  beforeEach(() => {
    resetChatPersistenceClient();
    providerMocks.deferred = createDeferred();
  });

  afterEach(() => {
    resetChatPersistenceClient();
    providerMocks.deferred = null;
    vi.restoreAllMocks();
  });

  it("keeps the post-combat offline error mounted and continues with progress after reconnecting", async () => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    await new DbRuntimeSnapshotRepository(client).saveCurrent({
      id: "current", updatedAt: "now",
      sessionSnapshot: { sessionState: "POST_COMBAT_READY", pipelineState: null, activeRequestId: null },
      pendingBattle: null, activeBattle: null,
    });
    const repo = getProviderSettingsRepository();
    const profile = await repo.getActiveProfile();
    vi.spyOn(repo, "getActiveProfile").mockResolvedValue({
      ...profile, kind: "openai-compatible", baseURL: "https://api.example.com/v1",
    });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const pinia = createPinia();
    setActivePinia(pinia);
    await router.push("/game");
    await router.isReady();
    const { default: MainGameView } = await import("@/pages/MainGameView.vue");
    render(MainGameView, { global: { plugins: [pinia, router] } });
    await waitFor(() => expect(screen.getByRole("region", { name: "消息列表" })).toHaveAttribute("aria-busy", "false"));

    await fireEvent.click(screen.getByRole("button", { name: "继续剧情" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("离线状态，远程 AI 需要联网");
    expect(screen.getByRole("button", { name: "继续剧情" })).toBeEnabled();

    online.mockReturnValue(true);
    await fireEvent.click(screen.getByRole("button", { name: "继续剧情" }));
    expect(await screen.findByText("正在生成回复")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "继续剧情" })).toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
    providerMocks.deferred?.resolve();
    expect(await screen.findByText("收到讯号，叙事继续。")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "继续剧情" })).toBeNull();
      expect(screen.queryByText("正在生成回复")).toBeNull();
      expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
    });
  });

  it("shows the submitted user message and locks input while provider streaming is pending", async () => {
    const endpoint = createInProcessDbWorkerEndpoint(createDbWorkerRuntime());
    const client = new DbWorkerClient(endpoint);
    await client.initialize();
    configureChatPersistenceClient(client);

    const pinia = createPinia();
    setActivePinia(pinia);
    await router.push("/game");
    await router.isReady();
    const { default: MainGameView } = await import("@/pages/MainGameView.vue");

    render(MainGameView, {
      global: {
        plugins: [pinia, router],
      },
    });

    await waitFor(() => expect(screen.getByRole("region", { name: "消息列表" })).toHaveAttribute("aria-busy", "false"));
    const textbox = screen.getByRole("textbox", { name: "故事输入框" });
    await fireEvent.update(textbox, "确认讯号是否发送。");
    await fireEvent.click(screen.getByRole("button", { name: "发送" }));

    expect(await screen.findByText("确认讯号是否发送。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
    expect(textbox).toBeDisabled();
    expect(screen.getByText("正在生成回复")).toBeInTheDocument();
    expect(screen.getByText(/已用时/)).toBeInTheDocument();

    providerMocks.deferred?.resolve();

    expect(await screen.findByText("收到讯号，叙事继续。")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
      expect(screen.getByRole("textbox", { name: "故事输入框" })).toBeEnabled();
      expect(screen.queryByText("正在生成回复")).not.toBeInTheDocument();
    });
  });
});
